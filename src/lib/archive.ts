import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import { findFolders } from "./cleanupDisk";
import { projectRoots, projectsDir, tildify } from "./paths";
import { platform, system32, which } from "./platform";
import type { ArchivedProject } from "./types";

/*
 * Archiving a project: its folder into one .tar.gz in .archived/ inside the
 * main projects folder (a dot-folder, so it's never listed as a project),
 * then the folder removed. Everything goes in but what the project can make
 * again (the folders Cleanup lists: node_modules, build output, caches), so
 * the source, the whole .git, uncommitted work and .env files all keep.
 *
 * The system's own tar does the work (macOS, Linux, and Windows 10 and later
 * all have one), run without a shell. The archive is written under a
 * temporary name, read back and counted, and only then named and the folder
 * removed; anything going wrong leaves the folder as it was. Names reach tar
 * through a file list, each starting "./", so none can read as an option.
 * Restoring puts the folder back where it was (or in the main projects
 * folder) and removes the archive once it's out.
 */

const run = promisify(execFile);
const SUFFIX = ".tar.gz";
const META = ".json";
const TAR_OPTS = { timeout: 30 * 60_000, maxBuffer: 256 * 1024 * 1024, windowsHide: true };

export class ArchiveError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

/** Where archived projects are kept. */
export const archiveDir = () => path.join(projectsDir(), ".archived");

function tarCommand(): string {
  const os = platform();
  const tar = os === "windows" ? system32("tar.exe") : os === "mac" ? "/usr/bin/tar" : which("tar");
  if (!tar || (os === "windows" && !fs.existsSync(tar))) throw new ArchiveError("Archiving needs tar, which wasn't found on this computer.", 501);
  return tar;
}

/**
 * Every entry under `dir` (relative, "/"-separated), folders included, apart
 * from `exclude` and what's inside them. Symlinks are entries, never followed.
 */
export async function archiveEntries(dir: string, exclude: string[]): Promise<string[]> {
  const skip = new Set(exclude);
  const out: string[] = [];
  const walk = async (rel: string) => {
    const entries = await fs.promises.readdir(rel ? path.join(dir, ...rel.split("/")) : dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (skip.has(r)) continue;
      out.push(r);
      if (e.isDirectory()) await walk(r);
    }
  };
  await walk("");
  return out;
}

/** A free archive name for `folder`: folder.tar.gz, else with the date, else numbered. */
export function archiveName(folder: string, taken: (name: string) => boolean, now = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  const tries = [folder, `${folder}-${day}`, ...Array.from({ length: 98 }, (_, i) => `${folder}-${day}-${i + 2}`)];
  const free = tries.map((t) => `${t}${SUFFIX}`).find((name) => !taken(name));
  if (!free) throw new ArchiveError(`Too many archives of ${folder} already.`, 409);
  return free;
}

interface Meta {
  project: string;
  folder: string;
  archivedAt: string;
  entries: number;
}

/** Archives `dir` (the project `project`) into .archived/ and removes the folder. The caller has checked it isn't running. Returns the archive's file name. */
export async function archiveProject(project: string, dir: string): Promise<string> {
  const tar = tarCommand();
  const into = archiveDir();
  await fs.promises.mkdir(into, { recursive: true });
  const file = archiveName(path.basename(dir), (name) => fs.existsSync(path.join(into, name)));
  const archive = path.join(into, file);
  const partial = `${archive}.partial`;
  const listFile = `${archive}.list`;
  try {
    const entries = await archiveEntries(dir, await findFolders(dir).catch(() => []));
    if (entries.length === 0) throw new ArchiveError(`${project} is empty; there's nothing to archive.`);
    await fs.promises.writeFile(listFile, entries.map((e) => `./${e}\0`).join(""));
    await run(tar, ["-czf", partial, "-C", dir, "--no-recursion", "--null", "-T", listFile], TAR_OPTS);
    // Read it back: every entry has to be there before the folder goes.
    const { stdout } = await run(tar, ["-tzf", partial], TAR_OPTS);
    const listed = stdout.split("\n").filter((l) => l.trim()).length;
    if (listed !== entries.length) throw new ArchiveError(`The archive of ${project} came out incomplete (${listed} of ${entries.length} entries), so the folder was kept.`, 500);
    const meta: Meta = { project, folder: dir, archivedAt: new Date().toISOString(), entries: entries.length };
    await fs.promises.writeFile(`${archive}${META}`, JSON.stringify(meta, null, 2));
    await fs.promises.rename(partial, archive);
  } catch (e) {
    await fs.promises.rm(partial, { force: true });
    await fs.promises.rm(`${archive}${META}`, { force: true });
    throw e instanceof ArchiveError ? e : new ArchiveError(`Couldn't archive ${project}: ${tarMessage(e)}`, 500);
  } finally {
    await fs.promises.rm(listFile, { force: true });
  }
  await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 2 });
  return file;
}

function tarMessage(e: unknown): string {
  const err = e as { stderr?: string; message?: string };
  return (err.stderr?.trim().split("\n").pop() || err.message || "tar failed").replace(/^tar(\.exe)?: /, "");
}

function readMeta(archive: string): Partial<Meta> {
  try {
    const m = JSON.parse(fs.readFileSync(`${archive}${META}`, "utf-8"));
    return m && typeof m === "object" ? m : {};
  } catch {
    return {};
  }
}

const stem = (file: string) => file.slice(0, -SUFFIX.length);

/** The archived projects, newest first. */
export function listArchives(): ArchivedProject[] {
  const dir = archiveDir();
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith(SUFFIX));
  } catch {
    return [];
  }
  return names
    .map((file): ArchivedProject | null => {
      const archive = path.join(dir, file);
      let st: fs.Stats;
      try {
        st = fs.statSync(archive);
      } catch {
        return null;
      }
      if (!st.isFile()) return null;
      const meta = readMeta(archive);
      return {
        file,
        project: typeof meta.project === "string" ? meta.project : stem(file),
        from: typeof meta.folder === "string" ? tildify(meta.folder) : null,
        bytes: st.size,
        archivedAt: typeof meta.archivedAt === "string" ? meta.archivedAt : st.mtime.toISOString(),
      };
    })
    .filter((p): p is ArchivedProject => p !== null)
    .sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}

/** An archive a request names: a bare file name that's in .archived/. */
function archivePath(file: unknown): string {
  if (typeof file !== "string" || !file.endsWith(SUFFIX) || path.basename(file) !== file || file.includes("\\") || file.startsWith(".")) throw new ArchiveError("Not an archived project", 400);
  const archive = path.join(archiveDir(), file);
  if (!fs.existsSync(archive)) throw new ArchiveError("That archive isn't there any more", 404);
  return archive;
}

/** Where an archive restores to: where it was, if that's still in a projects folder and free; else the main projects folder. */
export function restoreTarget(archive: string): string {
  const meta = readMeta(archive);
  // Both are absolute already: normalize rather than resolve, which would read as relative to the app's own folder.
  const roots = projectRoots().map((r) => path.normalize(r));
  if (typeof meta.folder === "string" && path.isAbsolute(meta.folder) && roots.includes(path.dirname(path.normalize(meta.folder)))) return path.normalize(meta.folder);
  const base = typeof meta.folder === "string" ? path.basename(meta.folder) : stem(path.basename(archive)).replace(/-\d{4}-\d{2}-\d{2}(-\d+)?$/, "");
  if (!base || base.startsWith(".") || /[\\/]/.test(base)) throw new ArchiveError("Can't tell which folder that archive restores to", 400);
  return path.join(projectsDir(), base);
}

/** Restores an archive into the projects folder, then removes the archive. Returns the folder it's in. */
export async function restoreProject(file: unknown): Promise<string> {
  const archive = archivePath(file);
  const target = restoreTarget(archive);
  if (fs.existsSync(/*turbopackIgnore: true*/ target)) throw new ArchiveError(`${tildify(target)} already exists. Move or rename it, then restore again.`, 409);
  const tar = tarCommand();
  await fs.promises.mkdir(target, { recursive: true });
  try {
    await run(tar, ["-xzf", archive, "-C", target], TAR_OPTS);
  } catch (e) {
    await fs.promises.rm(target, { recursive: true, force: true });
    throw new ArchiveError(`Couldn't restore ${path.basename(archive)}: ${tarMessage(e)}`, 500);
  }
  await fs.promises.rm(archive, { force: true });
  await fs.promises.rm(`${archive}${META}`, { force: true });
  return target;
}

/** Deletes an archived project for good. */
export async function deleteArchive(file: unknown): Promise<void> {
  const archive = archivePath(file);
  await fs.promises.rm(archive, { force: true });
  await fs.promises.rm(`${archive}${META}`, { force: true });
}
