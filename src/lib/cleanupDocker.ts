import { execFile } from "child_process";
import { promisify } from "util";
import { dockerMessage, dockerSnapshot, invalidateDocker, type Container } from "./docker";
import type { CleanupContainer, CleanupDocker, CleanupImage, CleanupResult, CleanupVolume } from "./types";

/*
 * Docker's leftovers for the Cleanup page: stopped containers, images no
 * container uses, volumes no container uses, and build cache, from one
 * `docker system df -v` (plus its short form for the build cache total).
 * Removing re-reads them first and only removes what is still a leftover, one
 * item at a time with Docker's own commands and never with --force, so
 * Docker still refuses anything in use. Ids and names travel as separate
 * arguments; nothing reaches a shell.
 */

const run = promisify(execFile);
const OPTS = { timeout: 60_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true };
const STOPPED = new Set(["exited", "created", "dead"]);

/** Docker's sizes ("62.07MB", "0B", "2.6MB (virtual 425MB)"): decimal units, as `docker system df` prints them. */
export function dockerSize(text: unknown): number {
  if (typeof text !== "string") return 0;
  const m = text.trim().match(/^(\d+(?:\.\d+)?)\s*([kmgtp]?)b/i);
  if (!m) return 0;
  return Math.round(Number(m[1]) * 1000 ** " kmgtp".indexOf(m[2].toLowerCase() || " "));
}

/** Docker's "a=1,b=2" label lists. A value can hold commas itself (config_files), so only a comma before another key starts a label. */
export function parseLabels(text: unknown): Record<string, string> {
  const labels: Record<string, string> = {};
  if (typeof text !== "string") return labels;
  for (const part of text.split(/,(?=[\w.-]+=)/)) {
    const eq = part.indexOf("=");
    if (eq > 0) labels[part.slice(0, eq)] = part.slice(eq + 1);
  }
  return labels;
}

/** "2026-11-07 16:00:46 -0800 PST" as an ISO time, or null. */
export function dockerTime(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const m = text.match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.\d+)? ([+-]\d\d)(\d\d)/);
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter((r): r is Row => !!r && typeof r === "object") : []);

/**
 * The leftovers in `docker system df -v --format {{json .}}` (`verbose`) and
 * the build cache total in `docker system df --format {{json .}}` (`summary`,
 * one JSON object per line). `containers` is the `docker ps -a` snapshot,
 * which knows each container's project and when it stopped.
 */
export function parseLeftovers(verbose: string, summary: string, containers: Container[]): Omit<CleanupDocker, "docker"> {
  const df = JSON.parse(verbose) as Row;

  const sizes = new Map(rows(df.Containers).map((c) => [String(c.ID), dockerSize(c.Size)]));
  const stopped: CleanupContainer[] = containers
    .filter((c) => STOPPED.has(c.state))
    .map((c) => ({
      id: c.id,
      name: c.name,
      image: c.image,
      state: c.state,
      bytes: sizes.get(c.id) ?? 0,
      project: c.project,
      stack: c.stack,
      finishedAt: c.finishedAt,
    }));

  // One row per repo:tag; an image with two tags is one image. "Containers" counts stopped ones too.
  const images = new Map<string, CleanupImage>();
  for (const r of rows(df.Images)) {
    const id = String(r.ID ?? "");
    const users = Number(r.Containers);
    if (!id || !Number.isInteger(users) || users !== 0) continue;
    const image = images.get(id) ?? { id, tags: [], bytes: dockerSize(r.UniqueSize ?? r.Size), createdAt: dockerTime(r.CreatedAt) };
    if (r.Repository !== "<none>" && r.Tag !== "<none>" && r.Repository) image.tags.push(`${r.Repository}:${r.Tag}`);
    images.set(id, image);
  }

  // A stack's volume says which project it's from through any of that stack's containers.
  const stackProjects = new Map<string, string>();
  for (const c of containers) if (c.stack && c.project) stackProjects.set(c.stack, c.project);
  const volumes: CleanupVolume[] = rows(df.Volumes)
    .filter((v) => String(v.Links) === "0" && typeof v.Name === "string" && v.Name)
    .map((v) => {
      const labels = parseLabels(v.Labels);
      const stack = labels["com.docker.compose.project"] || null;
      return {
        name: String(v.Name),
        bytes: dockerSize(v.Size),
        stack,
        volume: labels["com.docker.compose.volume"] || null,
        project: stack ? (stackProjects.get(stack) ?? null) : null,
        anonymous: "com.docker.volume.anonymous" in labels || (!stack && /^[0-9a-f]{64}$/.test(String(v.Name))),
      };
    });

  let cacheBytes = 0;
  for (const line of summary.split("\n")) {
    if (!line.trim()) continue;
    const r = JSON.parse(line) as Row;
    if (r.Type === "Build Cache") cacheBytes = dockerSize(r.Reclaimable);
  }
  const entries = rows(df.BuildCache).filter((b) => String(b.InUse) !== "true").length;

  const bySize = <T extends { bytes: number }>(a: T, b: T) => b.bytes - a.bytes;
  return {
    containers: stopped.sort((a, b) => (a.finishedAt ?? "").localeCompare(b.finishedAt ?? "")),
    images: [...images.values()].sort(bySize),
    volumes: volumes.sort(bySize),
    buildCache: { bytes: entries > 0 ? cacheBytes : 0, entries },
  };
}

const NONE = { containers: [], images: [], volumes: [], buildCache: { bytes: 0, entries: 0 } };

/** Docker's leftovers now; empty with the daemon's state when it isn't running. */
export async function dockerLeftovers(): Promise<CleanupDocker> {
  const snap = await dockerSnapshot();
  if (snap.daemon.state !== "running") return { docker: snap.daemon, ...NONE };
  try {
    const [verbose, summary] = await Promise.all([
      run("docker", ["system", "df", "-v", "--format", "{{json .}}"], OPTS),
      run("docker", ["system", "df", "--format", "{{json .}}"], OPTS),
    ]);
    return { docker: snap.daemon, ...parseLeftovers(verbose.stdout, summary.stdout, snap.containers) };
  } catch (e) {
    return { docker: snap.daemon, ...NONE, error: dockerMessage(e) };
  }
}

/** What the page asks to remove: container ids, image ids, volume names, and the build cache. */
export interface DockerRemoval {
  containers: string[];
  images: string[];
  volumes: string[];
  buildCache: boolean;
}

const strings = (v: unknown): string[] | null => (v === undefined ? [] : Array.isArray(v) && v.every((s) => typeof s === "string" && s.length > 0 && s.length <= 300) ? (v as string[]) : null);

/** The request's lists, or null if any isn't a list of names. */
export function dockerRemoval(body: Record<string, unknown>): DockerRemoval | null {
  const containers = strings(body.containers);
  const images = strings(body.images);
  const volumes = strings(body.volumes);
  if (!containers || !images || !volumes || (body.buildCache !== undefined && typeof body.buildCache !== "boolean")) return null;
  return { containers, images, volumes, buildCache: body.buildCache === true };
}

const shortId = (id: string) => id.replace(/^sha256:/, "").slice(0, 12);

/** Removes what was asked that's still a leftover; what isn't, or what Docker refuses, comes back in `failed`. */
export async function removeDockerLeftovers(ask: DockerRemoval): Promise<CleanupResult> {
  invalidateDocker();
  const now = await dockerLeftovers();
  if (now.docker.state !== "running") throw new Error(now.docker.message ?? "Docker isn't running");
  if (now.error) throw new Error(now.error);

  const result: CleanupResult = { removed: 0, failed: [] };
  const attempt = async (item: string, args: string[][]) => {
    try {
      for (const a of args) await run("docker", a, OPTS);
      result.removed += 1;
    } catch (e) {
      result.failed.push({ item, error: dockerMessage(e) });
    }
  };
  const gone = (item: string) => result.failed.push({ item, error: "Not unused any more, so it was left alone" });

  // Containers first: removing one can leave its image unused, but never the other way round.
  const containers = new Map(now.containers.map((c) => [c.id, c]));
  for (const id of ask.containers) {
    const c = containers.get(id);
    if (c) await attempt(c.name, [["rm", c.id]]);
    else gone(shortId(id));
  }
  const images = new Map(now.images.map((i) => [i.id, i]));
  for (const id of ask.images) {
    const image = images.get(id);
    // A tagged image goes when its last tag does; removing by id would refuse an image with two tags.
    if (image) await attempt(image.tags[0] ?? shortId(image.id), image.tags.length > 0 ? image.tags.map((t) => ["rmi", t]) : [["rmi", image.id]]);
    else gone(shortId(id));
  }
  const volumes = new Set(now.volumes.map((v) => v.name));
  for (const name of ask.volumes) {
    if (volumes.has(name)) await attempt(name, [["volume", "rm", name]]);
    else gone(name);
  }
  if (ask.buildCache) await attempt("Build cache", [["builder", "prune", "--all", "--force"]]);
  invalidateDocker();
  return result;
}
