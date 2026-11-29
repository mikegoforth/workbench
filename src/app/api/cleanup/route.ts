import { connection, NextRequest, NextResponse } from "next/server";
import { rejectNonLocal } from "@/lib/guard";
import { isSelf, listProjects, resolveProjectDir, tildify } from "@/lib/paths";
import { dockerLeftovers, dockerRemoval, removeDockerLeftovers } from "@/lib/cleanupDocker";
import { allGitLeftovers, removeGitLeftovers } from "@/lib/cleanupGit";
import { allProjectFolders, forgetFolders, removeFolders } from "@/lib/cleanupDisk";
import { runningProjects } from "@/lib/devenv";
import { listPorts } from "@/lib/ports";
import { ArchiveError, archiveDir, archiveProject, deleteArchive, listArchives, restoreProject } from "@/lib/archive";
import type { ArchiveList, CleanupDisk, CleanupGit, CleanupResult, CleanupSection, CleanupSummary } from "@/lib/types";

// The Cleanup page: leftovers that take space or clutter, by section.
//
// GET /api/cleanup?section=docker — stopped containers, unused images and volumes, build cache
// GET /api/cleanup?section=git — merged and gone branches, and stashes, per project
// GET /api/cleanup?section=disk[&fresh=1] — dependency, build and cache folders, measured
//   (each project's measurement is kept a few minutes; fresh=1 measures again)
// GET /api/cleanup?section=archived — projects archived into .archived/ in the projects folder
// GET /api/cleanup?section=summary — the totals the Dashboard's tile shows
//
// POST /api/cleanup — removes what the page lists and returns { result, data }, the
// section read again:
//   { section: "docker", containers?: [id], images?: [id], volumes?: [name], buildCache?: true }
//   { section: "git", projects: [{ project, branches?: [name], stashes?: [sha] }] }
//   { section: "disk", folders: [{ project, path }] }
//   { section: "archive", projects: [name] } — archive each into a .tar.gz and remove its folder (lib/archive.ts)
//   { section: "restore", files: [file] } — put each back in the projects folder
//   { section: "archived", files: [file] } — delete archives for good
// Each item is checked against a fresh read of that section first, so only
// what's still a leftover goes; the rest comes back in result.failed. Never
// Workbench's own folder, and no folders of a project that's running.

const SECTIONS: CleanupSection[] = ["docker", "git", "disk", "archived", "summary"];
const MAX_ITEMS = 500;

const projects = () => listProjects().projects.map((p) => ({ name: p.name, dir: p.dir }));

async function read(section: CleanupSection, fresh = false) {
  if (section === "docker") return dockerLeftovers();
  if (section === "git") return { projects: await allGitLeftovers(projects()) } satisfies CleanupGit;
  if (section === "archived") return { archives: listArchives(), dir: tildify(archiveDir()) } satisfies ArchiveList;
  if (section === "summary") return summary();
  return { folders: await allProjectFolders(projects(), fresh), measuredAt: new Date().toISOString() } satisfies CleanupDisk;
}

const bytes = (xs: { bytes: number }[]) => xs.reduce((n, x) => n + x.bytes, 0);

/** The Cleanup page's totals: the same reads, added up. Folder sizes come from the few-minute cache when they can. */
async function summary(): Promise<CleanupSummary> {
  const list = projects();
  const [docker, folders, git] = await Promise.all([dockerLeftovers(), allProjectFolders(list), allGitLeftovers(list)]);
  const dockerBytes = docker.docker.state === "running" && !docker.error ? bytes(docker.images) + bytes(docker.volumes) + bytes(docker.containers) + docker.buildCache.bytes : null;
  const folderBytes = bytes(folders);
  return {
    bytes: (dockerBytes ?? 0) + folderBytes,
    docker: dockerBytes,
    folders: folderBytes,
    gitItems: git.reduce((n, p) => n + p.branches.length + p.stashes.length, 0),
    archives: listArchives().length,
  };
}

export async function GET(request: NextRequest) {
  await connection();
  const rejected = rejectNonLocal(request, { write: false });
  if (rejected) return rejected;
  const section = request.nextUrl.searchParams.get("section") as CleanupSection;
  if (!SECTIONS.includes(section)) return NextResponse.json({ error: 'section must be "docker", "git", "disk", "archived" or "summary"' }, { status: 400 });
  try {
    return NextResponse.json(await read(section, request.nextUrl.searchParams.get("fresh") === "1"));
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

/** A project a removal may touch: one in the projects folders, never Workbench itself. */
function projectDir(name: unknown): string | null {
  const dir = resolveProjectDir(name);
  return dir && !isSelf(dir) ? dir : null;
}

const isList = (v: unknown): v is unknown[] => Array.isArray(v) && v.length <= MAX_ITEMS;
const names = (v: unknown): string[] | null => (v === undefined ? [] : isList(v) && v.every((s) => typeof s === "string" && s.length > 0 && s.length <= 300) ? (v as string[]) : null);

/** Projects with anything running: a dev server or script, a container, or a process started in their folder. */
async function busyProjects(): Promise<Set<string>> {
  const [running, ports] = await Promise.all([runningProjects(), listPorts().catch(() => null)]);
  const busy = new Set(running.projects.map((p) => p.name));
  for (const p of ports?.ports ?? []) if ("project" in p.owner && p.owner.project) busy.add(p.owner.project);
  return busy;
}

/** One item's removal as a result: removed, or the reason it wasn't. */
async function attempt(item: string, fn: () => Promise<unknown>): Promise<CleanupResult> {
  try {
    await fn();
    return { removed: 1, failed: [] };
  } catch (e) {
    return { removed: 0, failed: [{ item, error: e instanceof ArchiveError ? e.message : (e as Error).message }] };
  }
}

export async function POST(request: NextRequest) {
  const rejected = rejectNonLocal(request, { write: true });
  if (rejected) return rejected;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  const section = body.section as CleanupSection | "archive" | "restore";
  const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

  try {
    let result: CleanupResult = { removed: 0, failed: [] };
    const add = (r: CleanupResult) => {
      result = { removed: result.removed + r.removed, failed: [...result.failed, ...r.failed] };
    };

    if (section === "docker") {
      const ask = dockerRemoval(body);
      if (!ask) return bad("containers, images and volumes must be lists of ids or names");
      add(await removeDockerLeftovers(ask));
    } else if (section === "git") {
      if (!isList(body.projects)) return bad("projects must be a list");
      const asks: { project: string; branches: string[]; stashes: string[] }[] = [];
      for (const p of body.projects as Record<string, unknown>[]) {
        const branches = names(p?.branches);
        const stashes = names(p?.stashes);
        if (typeof p?.project !== "string" || !branches || !stashes) return bad("each project needs a name, and lists of branches and stashes");
        asks.push({ project: p.project, branches, stashes });
      }
      for (const ask of asks) {
        const dir = projectDir(ask.project);
        if (!dir) result.failed.push({ item: ask.project, error: "Project not found" });
        else add(await removeGitLeftovers(ask.project, dir, ask.branches, ask.stashes));
      }
    } else if (section === "disk") {
      if (!isList(body.folders)) return bad("folders must be a list");
      const byProject = new Map<string, string[]>();
      for (const f of body.folders as Record<string, unknown>[]) {
        if (typeof f?.project !== "string" || typeof f?.path !== "string" || !f.path) return bad("each folder needs a project and a path");
        byProject.set(f.project, [...(byProject.get(f.project) ?? []), f.path]);
      }
      const busy = await busyProjects();
      for (const [project, paths] of byProject) {
        const dir = projectDir(project);
        if (!dir) result.failed.push({ item: project, error: "Project not found" });
        else if (busy.has(project)) for (const p of paths) result.failed.push({ item: `${project}: ${p}`, error: `${project} is running. Stop it first.` });
        else {
          forgetFolders(dir);
          add(await removeFolders(project, dir, paths));
        }
      }
    } else if (section === "archive") {
      const asked = names(body.projects);
      if (!asked || asked.length === 0) return bad("projects must be a list of project names");
      const busy = await busyProjects();
      for (const project of asked) {
        const dir = projectDir(project);
        if (!dir) result.failed.push({ item: project, error: "Project not found" });
        else if (busy.has(project)) result.failed.push({ item: project, error: `${project} is running. Stop it first.` });
        else add(await attempt(project, () => archiveProject(project, dir)));
      }
    } else if (section === "restore" || section === "archived") {
      const files = names(body.files);
      if (!files || files.length === 0) return bad("files must be a list of archives");
      for (const file of files) add(await attempt(file, () => (section === "restore" ? restoreProject(file) : deleteArchive(file))));
    } else {
      return bad('section must be "docker", "git", "disk", "archive", "restore" or "archived"');
    }
    const after: CleanupSection = section === "archive" || section === "restore" ? "archived" : section;
    return NextResponse.json({ result, data: await read(after) });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
