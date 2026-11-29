import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import { git } from "./gitinfo";
import { mapLimit } from "./cleanupGit";
import { platform } from "./platform";
import type { CleanupFolder, CleanupResult } from "./types";

/*
 * Folders a project can make again (dependencies, build output, caches), for
 * the Cleanup page, measured with `du` (a walk on Windows).
 *
 * In a git repo a folder only counts when git ignores it, so nothing that's
 * committed is ever offered; build, dist and out are only ever taken from
 * there. Outside git only names nothing else uses (node_modules, .next…), at
 * the project's top level. Symlinks are never followed or removed. Removing
 * re-finds a project's folders and removes only one that's still on that list.
 */

const run = promisify(execFile);

interface Kind {
  kind: string;
  rebuild: string;
  /** Safe to take outside git too: nothing but that tool makes a folder of this name. */
  anywhere?: boolean;
}

const FOLDERS: Record<string, Kind> = {
  node_modules: { kind: "Dependencies", rebuild: "npm install", anywhere: true },
  ".next": { kind: "Next.js build", rebuild: "The next build or dev run", anywhere: true },
  ".nuxt": { kind: "Nuxt build", rebuild: "The next build or dev run", anywhere: true },
  ".svelte-kit": { kind: "SvelteKit build", rebuild: "The next build or dev run", anywhere: true },
  ".turbo": { kind: "Turborepo cache", rebuild: "Builds again as needed", anywhere: true },
  ".parcel-cache": { kind: "Parcel cache", rebuild: "Builds again as needed", anywhere: true },
  ".angular": { kind: "Angular cache", rebuild: "Builds again as needed", anywhere: true },
  ".expo": { kind: "Expo cache", rebuild: "The next Expo start" },
  ".output": { kind: "Build output", rebuild: "The next build" },
  dist: { kind: "Build output", rebuild: "The next build" },
  build: { kind: "Build output", rebuild: "The next build" },
  out: { kind: "Build output", rebuild: "The next build" },
  coverage: { kind: "Test coverage", rebuild: "The next test run with coverage" },
  target: { kind: "Rust or Java build", rebuild: "The next build" },
  ".gradle": { kind: "Gradle cache", rebuild: "The next Gradle build" },
  ".venv": { kind: "Python environment", rebuild: "Recreate it and reinstall the requirements" },
  venv: { kind: "Python environment", rebuild: "Recreate it and reinstall the requirements" },
  ".pytest_cache": { kind: "pytest cache", rebuild: "The next test run" },
  ".mypy_cache": { kind: "mypy cache", rebuild: "The next type check" },
  ".ruff_cache": { kind: "Ruff cache", rebuild: "The next lint" },
  ".dart_tool": { kind: "Dart tools", rebuild: "flutter pub get" },
  Pods: { kind: "CocoaPods", rebuild: "pod install" },
  ".cache": { kind: "Cache", rebuild: "Builds again as needed" },
};

/** Folders smaller than this aren't worth a line. */
export const MIN_BYTES = 1024 * 1024;
const MAX_DEPTH = 4;
const TTL_MS = 10 * 60_000;

/** How node_modules in `dir` comes back, by the nearest lockfile up to the project's folder (a workspace keeps one at its root). */
export function installCommand(dir: string, root: string = dir): string {
  for (let d = dir; ; d = path.dirname(d)) {
    const has = (f: string) => fs.existsSync(path.join(d, f));
    if (has("pnpm-lock.yaml")) return "pnpm install";
    if (has("yarn.lock")) return "yarn install";
    if (has("bun.lock") || has("bun.lockb")) return "bun install";
    if (has("package-lock.json") || d === root || path.dirname(d) === d || !d.startsWith(root)) return "npm install";
  }
}

/** The candidates in `git ls-files -z -o -i --exclude-standard --directory` output: known folder names, not too deep. */
export function ignoredFolders(stdout: string): string[] {
  return stdout
    .split("\0")
    .filter((p) => p.endsWith("/"))
    .map((p) => p.slice(0, -1))
    .filter((p) => {
      const parts = p.split("/");
      return parts.length <= MAX_DEPTH && Object.hasOwn(FOLDERS, parts[parts.length - 1]) && !parts.slice(0, -1).includes("node_modules");
    });
}

/** The project's regenerable folders (relative, "/"-separated), without sizes. Real folders only, never symlinks. */
export async function findFolders(dir: string): Promise<string[]> {
  let found: string[];
  if (fs.existsSync(path.join(dir, ".git"))) {
    const out = await git(dir, ["ls-files", "-z", "-o", "-i", "--exclude-standard", "--directory"], 30_000);
    found = ignoredFolders(out.stdout);
  } else {
    found = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && Object.hasOwn(FOLDERS, e.name) && FOLDERS[e.name].anywhere)
      .map((e) => e.name);
  }
  return found.filter((rel) => {
    try {
      return fs.lstatSync(path.join(dir, ...rel.split("/"))).isDirectory();
    } catch {
      return false;
    }
  });
}

/** `du -sk` output ("1234\t./node_modules") as bytes by path. */
export function parseDu(stdout: string): Map<string, number> {
  const sizes = new Map<string, number>();
  for (const line of stdout.split("\n")) {
    const m = line.match(/^(\d+)\t(?:\.\/)?(.+)$/);
    if (m) sizes.set(m[2], Number(m[1]) * 1024);
  }
  return sizes;
}

/** A folder's size by walking it (Windows has no du); symlinks count as nothing. */
export async function walkSize(dir: string): Promise<number> {
  let total = 0;
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += await walkSize(p);
    else if (e.isFile()) total += await fs.promises.stat(p).then((s) => s.size, () => 0);
  }
  return total;
}

async function sizes(dir: string, rels: string[]): Promise<Map<string, number>> {
  if (rels.length === 0) return new Map();
  if (platform() === "windows") {
    return new Map(await Promise.all(rels.map(async (rel) => [rel, await walkSize(path.join(dir, ...rel.split("/")))] as const)));
  }
  // du prints what it could measure even when it can't read some files (and then exits 1).
  const args = ["-sk", ...rels.map((r) => `./${r}`)];
  const out = await run("du", args, { cwd: dir, timeout: 120_000, maxBuffer: 4 * 1024 * 1024 }).then(
    (r) => r.stdout,
    (e: { stdout?: string }) => e.stdout ?? ""
  );
  return parseDu(out);
}

const cache = new Map<string, { at: number; folders: CleanupFolder[] }>();

/** Forget a project's measurements (after removing some of its folders). */
export function forgetFolders(dir: string) {
  cache.delete(dir);
}

/** A project's regenerable folders of 1 MB or more, biggest first; measured once every few minutes unless `fresh`. */
export async function projectFolders(project: string, dir: string, fresh = false): Promise<CleanupFolder[]> {
  const hit = cache.get(dir);
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.folders.map((f) => ({ ...f, project }));
  const rels = await findFolders(dir);
  const measured = await sizes(dir, rels);
  const folders = rels
    .map((rel): CleanupFolder => {
      const name = rel.split("/").pop()!;
      const parent = path.join(dir, ...rel.split("/").slice(0, -1));
      return {
        project,
        path: rel,
        kind: FOLDERS[name].kind,
        rebuild: name === "node_modules" ? installCommand(parent, dir) : FOLDERS[name].rebuild,
        bytes: measured.get(rel) ?? 0,
      };
    })
    .filter((f) => f.bytes >= MIN_BYTES)
    .sort((a, b) => b.bytes - a.bytes);
  cache.set(dir, { at: Date.now(), folders });
  return folders;
}

/** Every project's folders, biggest first; a project that can't be read is passed over. */
export async function allProjectFolders(projects: { name: string; dir: string }[], fresh = false): Promise<CleanupFolder[]> {
  const found = await mapLimit(projects, 4, (p) => projectFolders(p.name, p.dir, fresh).catch(() => [] as CleanupFolder[]));
  return found.flat().sort((a, b) => b.bytes - a.bytes);
}

/** Removes the asked folders of one project that are still on its list. The caller has checked the project isn't running. */
export async function removeFolders(project: string, dir: string, rels: string[]): Promise<CleanupResult> {
  const allowed = new Set(await findFolders(dir));
  const result: CleanupResult = { removed: 0, failed: [] };
  for (const rel of new Set(rels)) {
    const item = `${project}: ${rel}`;
    if (!allowed.has(rel)) {
      result.failed.push({ item, error: "Not a folder Cleanup can remove" });
      continue;
    }
    try {
      await fs.promises.rm(path.join(dir, ...rel.split("/")), { recursive: true, force: true, maxRetries: 2 });
      result.removed += 1;
    } catch (e) {
      result.failed.push({ item, error: (e as Error).message });
    }
  }
  forgetFolders(dir);
  return result;
}
