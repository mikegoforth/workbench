import fs from "fs";
import os from "os";
import path from "path";
import { platform } from "./platform";
import { MAX_EXTRA_PROJECT_DIRS, readSettings } from "./settings";

/** Used when nothing else names a projects folder. */
export const DEFAULT_PROJECTS_DIR = path.join(os.homedir(), "Projects");

/**
 * workbench's own checkout, when it runs with `npm run dev` (the server's
 * working folder). It's left out of the project list and can't start or stop
 * itself. Matched by path, not name, so a clone under any name is recognized
 * and an unrelated project that happens to be called "workbench" isn't hidden.
 * The desktop app's server runs from Application Support, so nothing matches.
 */
// process.cwd() is already absolute. Wrapping it in path.resolve() makes the
// build's file tracer copy the whole project into the server bundle.
const SELF_DIR = process.cwd();
export const isSelf = (dir: string): boolean => path.resolve(dir) === SELF_DIR;

/** Where the projects folder came from: saved in settings, the env var, or the default. */
export type ProjectsDirSource = "settings" | "env" | "default";

/** `~` or `~/x` (also `~\\x` on Windows) → an absolute path under the home folder. Anything else is returned as is. */
export function expandHome(p: string): string {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || (platform() === "windows" && p.startsWith("~\\"))) return path.join(os.homedir(), p.slice(2));
  return p;
}

/**
 * An absolute path with the home folder shortened to `~`, for display. The
 * rest keeps the platform's separators (`~\\code` on Windows, where paths
 * also match whatever their case).
 */
export function tildify(p: string): string {
  const home = os.homedir();
  const fold = platform() === "windows" ? (s: string) => s.toLowerCase() : (s: string) => s;
  if (fold(p) === fold(home)) return "~";
  return fold(p).startsWith(fold(home + path.sep)) ? "~" + p.slice(home.length) : p;
}

/**
 * The folder scanned for projects; each direct subfolder is one project.
 * Settings (chosen in the app) win over WORKBENCH_PROJECTS_DIR, which wins over ~/Projects.
 */
export function projectsDirInfo(): { dir: string; source: ProjectsDirSource } {
  const saved = readSettings().projectsDir;
  if (saved) return { dir: saved, source: "settings" };
  const env = process.env.WORKBENCH_PROJECTS_DIR?.trim();
  if (env) return { dir: path.resolve(expandHome(env)), source: "env" };
  return { dir: DEFAULT_PROJECTS_DIR, source: "default" };
}

export function projectsDir(): string {
  return projectsDirInfo().dir;
}

const FULL_PATH_EXAMPLE: Partial<Record<ReturnType<typeof platform>, string>> = {
  mac: "~/Projects or /Users/you/code",
  linux: "~/Projects or /home/you/code",
  windows: "~\\Projects or C:\\Users\\you\\code",
};

/**
 * Check a folder someone asked to use as the projects folder. Accepts `~`
 * paths; must be absolute, an existing directory, and not the filesystem root.
 */
export function validateProjectsDir(input: unknown): { dir: string } | { error: string } {
  if (typeof input !== "string" || !input.trim() || input.length > 1024) {
    return { error: "Enter a folder path" };
  }
  const expanded = expandHome(input.trim());
  if (!path.isAbsolute(expanded)) {
    return { error: `Use a full path, like ${FULL_PATH_EXAMPLE[platform()] ?? FULL_PATH_EXAMPLE.mac}` };
  }
  const dir = path.resolve(expanded);
  if (dir === path.parse(dir).root) {
    return { error: "Pick a folder that holds your projects, not the whole disk" };
  }
  try {
    if (!fs.statSync(dir).isDirectory()) return { error: `${tildify(dir)} isn't a folder` };
  } catch {
    return { error: `${tildify(dir)} doesn't exist` };
  }
  return { dir };
}

/** The extra folders of projects added in Preferences, in the order added. */
export function extraProjectDirs(): string[] {
  return readSettings().extraProjectDirs ?? [];
}

/** Every folder scanned for projects: the main one first, then the extra ones in the order added. */
export function projectRoots(): string[] {
  return [projectsDir(), ...extraProjectDirs()];
}

/**
 * One project. `name` is what Workbench knows it by (in links, notes and
 * requests): its folder's name, or, when an earlier projects folder already has
 * a project by that name, the folder's name and its projects folder's, like
 * "amplen (repo)". `folder` is the folder's own name.
 */
export interface ProjectFolderEntry {
  name: string;
  folder: string;
  dir: string;
  root: string;
}

/** Each projects folder's short label, for telling same-named projects apart: its folder's name, numbered if two share one. */
function rootLabels(roots: string[]): string[] {
  const used = new Map<string, number>();
  return roots.map((root) => {
    const base = path.basename(root) || root;
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return n === 1 ? base : `${base} ${n}`;
  });
}

/**
 * The projects: the folders directly inside each projects folder (not
 * dot-folders, not Workbench itself unless asked), main folder first. A name
 * an earlier folder already has gets its projects folder's label added, like
 * "amplen (repo)", so both show and the first keeps its notes and settings.
 * Only a folder whose labelled name is taken too (vanishingly rare) is left
 * out, in `skipped`. Throws if the main folder can't be read (the app shows
 * that); an extra folder that's gone is passed over.
 */
export function listProjects({ includeSelf = false } = {}): { projects: ProjectFolderEntry[]; skipped: ProjectFolderEntry[] } {
  const fold = platform() === "windows" ? (s: string) => s.toLowerCase() : (s: string) => s;
  const roots = projectRoots();
  const labels = rootLabels(roots);
  const seen = new Set<string>();
  const projects: ProjectFolderEntry[] = [];
  const skipped: ProjectFolderEntry[] = [];
  roots.forEach((root, i) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch (error) {
      if (i === 0) throw error;
      return;
    }
    for (const e of entries) {
      if (!e.isDirectory() || !isProjectName(e.name)) continue;
      const dir = path.join(root, e.name);
      if (!includeSelf && isSelf(dir)) continue;
      const name = seen.has(fold(e.name)) ? `${e.name} (${labels[i]})` : e.name;
      const entry = { name, folder: e.name, dir, root };
      if (seen.has(fold(name)) || !isProjectName(name)) skipped.push(entry);
      else {
        seen.add(fold(name));
        projects.push(entry);
      }
    }
  });
  return { projects, skipped };
}

/**
 * The name of the project a folder is in, by its place under the projects
 * folders, or null outside them. A project folder that has since gone keeps
 * the name it would have, so its leftover containers still say whose they are.
 */
export function projectNameOf(dir: string): string | null {
  const roots = projectRoots();
  let listed: ProjectFolderEntry[] = [];
  try {
    listed = listProjects({ includeSelf: true }).projects;
  } catch {
    // The main folder can't be read: path math alone.
  }
  for (const [i, root] of roots.entries()) {
    const rel = path.relative(root, dir);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) continue;
    const folder = rel.split(path.sep)[0];
    const found = listed.find((p) => p.root === root && p.folder === folder);
    if (found) return found.name;
    const taken = listed.some((p) => p.name === folder);
    return taken ? `${folder} (${rootLabels(roots)[i]})` : folder;
  }
  return null;
}

/** Is `child` inside `parent` (or the same folder)? */
function within(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Check a folder someone asked to add as an extra projects folder: what
 * validateProjectsDir checks, and that it neither is, sits inside, nor holds a
 * projects folder already listed (its folders would be projects twice).
 */
export function validateExtraProjectsDir(input: unknown): { dir: string } | { error: string } {
  const checked = validateProjectsDir(input);
  if ("error" in checked) return checked;
  const { dir } = checked;
  for (const root of projectRoots()) {
    if (path.resolve(root) === dir) return { error: `${tildify(dir)} is already a projects folder` };
    if (within(dir, root)) return { error: `${tildify(dir)} is inside ${tildify(root)}, whose folders are already projects` };
    if (within(root, dir)) return { error: `${tildify(dir)} holds ${tildify(root)}, which is already a projects folder` };
  }
  if (extraProjectDirs().length >= MAX_EXTRA_PROJECT_DIRS) return { error: `Up to ${MAX_EXTRA_PROJECT_DIRS} extra folders` };
  return { dir };
}

/** Where a folder is, for display: relative to the projects folder it's in, else with ~ for home. */
export function displayDir(dir: string): string {
  for (const root of projectRoots()) {
    const rel = path.relative(root, dir);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) return rel;
  }
  return tildify(dir);
}

/**
 * Names Windows treats specially in any folder: characters it doesn't allow
 * (":" would name an alternate data stream), a trailing dot or space (dropped,
 * so " .." would mean the folder itself), and device names such as NUL or COM1.
 */
const WINDOWS_UNSAFE_NAME = /[<>:"|?*\x00-\x1f]|[. ]$|^(con|prn|aux|nul|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(\.|$)/i;

/**
 * Resolve a project name from a request to its folder inside one of the
 * projects folders. Only bare folder names are accepted (no separators, no
 * dot-folders; on Windows also no backslashes, drive letters or names Windows
 * rewrites), so a caller can never reach a path outside them. Returns null if invalid or
 * missing.
 *
 * Names come from listProjects, so with extra projects folders a same-named
 * project in a later one is reached by its labelled name, like "amplen (repo)".
 */
export function resolveProjectDir(name: unknown): string | null {
  if (!isProjectName(name)) return null;
  const fold = platform() === "windows" ? (s: string) => s.toLowerCase() : (s: string) => s;
  try {
    // Workbench's own folder too: callers say why it can't be used.
    return listProjects({ includeSelf: true }).projects.find((p) => fold(p.name) === fold(name))?.dir ?? null;
  } catch {
    return null;
  }
}

/** A bare folder name a request may use for a project: see resolveProjectDir. */
function isProjectName(name: unknown): name is string {
  const windows = platform() === "windows";
  return !(
    typeof name !== "string" ||
    !name ||
    name.startsWith(".") ||
    name !== (windows ? path.win32 : path).basename(name) ||
    (windows && WINDOWS_UNSAFE_NAME.test(name)) ||
    // Names are used as keys in saved settings and notes.
    name === "__proto__"
  );
}
