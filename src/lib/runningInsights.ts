import { formatBytes } from "./format";
import type { DevService, ListeningPort } from "./types";

/*
 * Plain-language readings of what's running, for the Running page: why a
 * service needs a look, and what's notable about the ports projects hold.
 * Pure and client-safe.
 */

export interface Problem {
  severity: "bad" | "warn";
  text: string;
}

/** Why a service needs a look, in a sentence; null when it doesn't. */
export function serviceProblem(s: Pick<DevService, "name" | "state" | "health" | "exitCode" | "oomKilled" | "memoryLimit">): Problem | null {
  const limit = s.memoryLimit ? ` (its limit is ${formatBytes(s.memoryLimit)})` : "";
  if (s.state === "restarting") {
    if (s.oomKilled) return { severity: "bad", text: `${s.name} keeps running out of memory${limit} and restarting.` };
    const code = s.exitCode !== null && s.exitCode !== 0 ? ` (last exit code ${s.exitCode})` : "";
    return { severity: "bad", text: `${s.name} keeps crashing and restarting${code}.` };
  }
  if (s.state === "exited") {
    if (s.oomKilled) return { severity: "bad", text: `${s.name} ran out of memory${limit} and Docker stopped it (exit 137).` };
    if (s.exitCode !== null && s.exitCode !== 0) return { severity: "bad", text: `${s.name} exited with code ${s.exitCode}.` };
    return null;
  }
  if (s.state === "dead") return { severity: "bad", text: `${s.name} is dead: Docker couldn't stop or remove it cleanly.` };
  if (s.state === "paused") return { severity: "warn", text: `${s.name} is paused.` };
  if (s.state === "running" && s.health === "unhealthy") return { severity: "bad", text: `${s.name} is failing its health check.` };
  return null;
}

export interface PortRow {
  port: number;
  /** http://localhost:<port> when it's likely a web page. */
  url: string | null;
  project: string;
  /** What holds it, in a few words: "dev server", "postgres", "script lint". */
  what: string;
  /** Reachable beyond this machine. */
  exposed: boolean;
}

export interface PortCluster {
  /** Image name without registry or tag, e.g. "postgres". */
  image: string;
  ports: number[];
  /** How many projects run one. */
  projects: number;
}

export interface PortNotes {
  /** Ports held by the given projects, in order. */
  rows: PortRow[];
  /** The same image published by several projects (e.g. a Postgres each). */
  clusters: PortCluster[];
  /** The lowest free port in the 3000s, when projects use that range. */
  nextFree3000: number | null;
}

/** "docker.io/library/postgres:17@sha256:…" → "postgres". */
export function imageBase(image: string): string {
  const noDigest = image.split("@")[0];
  const last = noDigest.slice(noDigest.lastIndexOf("/") + 1);
  return last.split(":")[0];
}

function ownerProject(p: ListeningPort): string | null {
  const o = p.owner;
  return o.kind === "run" || o.kind === "container" || o.kind === "process" ? o.project : null;
}

function describe(p: ListeningPort): string {
  const o = p.owner;
  if (o.kind === "run") return o.task === "dev" ? "dev server" : o.task === "install" ? "installing" : `script ${o.script ?? ""}`.trim();
  if (o.kind === "container") return o.service ?? o.container;
  return p.process ?? "process";
}

/** The ports `projects` hold, plus what stands out about them. */
export function portNotes(all: ListeningPort[], projects: Set<string>): PortNotes {
  const rows: PortRow[] = [];
  const seen = new Set<number>();
  for (const p of [...all].sort((a, b) => a.port - b.port)) {
    const project = ownerProject(p);
    if (!project || !projects.has(project) || seen.has(p.port)) continue;
    seen.add(p.port);
    rows.push({ port: p.port, url: p.url, project, what: describe(p), exposed: p.scope === "network" });
  }

  const byImage = new Map<string, { ports: number[]; projects: Set<string> }>();
  for (const p of all) {
    const project = ownerProject(p);
    if (p.owner.kind !== "container" || !project || !projects.has(project)) continue;
    const base = imageBase(p.owner.image);
    const entry = byImage.get(base) ?? { ports: [], projects: new Set<string>() };
    if (!entry.ports.includes(p.port)) entry.ports.push(p.port);
    entry.projects.add(project);
    byImage.set(base, entry);
  }
  const clusters = [...byImage.entries()]
    .filter(([, e]) => e.projects.size >= 2)
    .map(([image, e]) => ({ image, ports: e.ports.sort((a, b) => a - b), projects: e.projects.size }))
    .sort((a, b) => a.ports[0] - b.ports[0]);

  let nextFree3000: number | null = null;
  if (rows.some((r) => r.port >= 3000 && r.port <= 3099)) {
    const taken = new Set(all.map((p) => p.port));
    for (let port = 3000; port <= 3099; port++) {
      if (!taken.has(port)) {
        nextFree3000 = port;
        break;
      }
    }
  }

  return { rows, clusters, nextFree3000 };
}

export type LineKind = "error" | "warn" | "info";

const ERROR_LINE = /\b(error|exception|fatal|panic|killed|traceback|segfault)\b|exit(?:ed)?(?: with)? code [1-9]/i;
const WARN_LINE = /\bwarn(?:ing)?\b/i;

/** How a log line reads: an error, a warning, or ordinary output. */
export const lineKind = (text: string): LineKind => (ERROR_LINE.test(text) ? "error" : WARN_LINE.test(text) ? "warn" : "info");
