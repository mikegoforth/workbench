import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allProjectFolders, findFolders, forgetFolders, ignoredFolders, installCommand, MIN_BYTES, parseDu, projectFolders, removeFolders, walkSize } from "./cleanupDisk";

// Real folders, git and du (a walk on Windows) in the system temp folder.

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workbench-cleanup-disk-")));
const env = { GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.com", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: path.join(root, "none") };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: { ...process.env, ...env }, stdio: "pipe" });
const write = (file: string, bytes = 10) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.alloc(bytes, 1));
};
const BIG = MIN_BYTES + 1024;

let n = 0;
/** A git repo ignoring node_modules, dist and .next; dist/ also has a committed file in one subfolder. */
function gitProject() {
  const dir = path.join(root, `repo-${++n}`);
  write(path.join(dir, ".gitignore"));
  fs.writeFileSync(path.join(dir, ".gitignore"), "node_modules/\n.next/\nbuild/\npackages/*/dist/\ncoverage/\n");
  write(path.join(dir, "src", "index.ts"));
  write(path.join(dir, "node_modules", "dep", "big.bin"), BIG);
  write(path.join(dir, ".next", "cache.bin"), BIG);
  write(path.join(dir, "packages", "ui", "dist", "out.js"), BIG);
  write(path.join(dir, "packages", "ui", "node_modules", "x.bin"), BIG);
  write(path.join(dir, "coverage", "tiny.txt"), 10);
  // "build" is ignored but has a committed file, so it isn't wholly regenerable.
  write(path.join(dir, "build", "keep.txt"));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "add", "-f", "build/keep.txt");
  git(dir, "commit", "-q", "-m", "first");
  write(path.join(dir, "build", "generated.bin"), BIG);
  // A folder git doesn't ignore, named like one that's regenerable: never offered.
  write(path.join(dir, "out", "page.html"), BIG);
  git(dir, "add", "out");
  git(dir, "commit", "-q", "-m", "out");
  return dir;
}

beforeEach(() => {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("parsers", () => {
  it("keeps known, ignored folders from git's list, not too deep and not inside node_modules", () => {
    const out = ["node_modules/", ".env", "dist/", "a/b/c/d/dist/", "x/node_modules/y/dist/", "data/", "apps/web/.next/", ""].join("\0");
    expect(ignoredFolders(out)).toEqual(["node_modules", "dist", "apps/web/.next"]);
  });

  it("reads du's output as bytes", () => {
    expect(parseDu("1024\t./node_modules\n8\t./apps/web/.next\nnoise\n")).toEqual(new Map([["node_modules", 1024 * 1024], ["apps/web/.next", 8 * 1024]]));
  });

  it("names the install command by the nearest lockfile, up to the project", () => {
    const dir = path.join(root, "locks");
    write(path.join(dir, "pnpm-lock.yaml"));
    fs.mkdirSync(path.join(dir, "apps", "web"), { recursive: true });
    expect(installCommand(path.join(dir, "apps", "web"), dir)).toBe("pnpm install");
    write(path.join(dir, "apps", "web", "yarn.lock"));
    expect(installCommand(path.join(dir, "apps", "web"), dir)).toBe("yarn install");
    const bun = path.join(root, "bun");
    write(path.join(bun, "bun.lock"));
    expect(installCommand(bun)).toBe("bun install");
    const plain = path.join(root, "plain");
    fs.mkdirSync(plain);
    expect(installCommand(plain)).toBe("npm install");
  });

  it("walks a folder's size, not following symlinks", async () => {
    const dir = path.join(root, "walk");
    write(path.join(dir, "a.bin"), 100);
    write(path.join(dir, "sub", "b.bin"), 50);
    if (process.platform !== "win32") fs.symlinkSync(root, path.join(dir, "link"));
    expect(await walkSize(dir)).toBe(150);
    expect(await walkSize(path.join(root, "missing"))).toBe(0);
  });
});

describe("findFolders", () => {
  it("in a git repo, takes only wholly ignored folders with known names", async () => {
    const dir = gitProject();
    expect((await findFolders(dir)).sort()).toEqual([".next", "coverage", "node_modules", "packages/ui/dist", "packages/ui/node_modules"]);
  });

  it("outside git, takes only names nothing else uses, at the top", async () => {
    const dir = path.join(root, "plain-project");
    write(path.join(dir, "node_modules", "a.bin"));
    write(path.join(dir, ".next", "a.bin"));
    write(path.join(dir, "dist", "a.bin"));
    write(path.join(dir, "sub", "node_modules", "a.bin"));
    expect((await findFolders(dir)).sort()).toEqual([".next", "node_modules"]);
  });

  it.skipIf(process.platform === "win32")("never takes a symlink", async () => {
    const dir = path.join(root, "linked");
    fs.mkdirSync(dir);
    fs.symlinkSync(root, path.join(dir, "node_modules"));
    expect(await findFolders(dir)).toEqual([]);
  });
});

describe("projectFolders", () => {
  it("measures them, biggest first, leaving out small ones", async () => {
    const dir = gitProject();
    const folders = await projectFolders("app", dir);
    expect(folders.map((f) => f.path).sort()).toEqual([".next", "node_modules", "packages/ui/dist", "packages/ui/node_modules"]);
    for (const f of folders) expect(f.bytes).toBeGreaterThanOrEqual(MIN_BYTES);
    expect(folders.find((f) => f.path === "node_modules")).toMatchObject({ project: "app", kind: "Dependencies", rebuild: "npm install" });
    expect(folders.find((f) => f.path === ".next")).toMatchObject({ kind: "Next.js build" });
  });

  it("remembers a measurement until asked to measure again or told to forget", async () => {
    const dir = gitProject();
    const first = await projectFolders("app", dir);
    write(path.join(dir, "node_modules", "more.bin"), BIG);
    expect(await projectFolders("app", dir)).toEqual(first);
    const fresh = await projectFolders("app", dir, true);
    expect(fresh.find((f) => f.path === "node_modules")!.bytes).toBeGreaterThan(first.find((f) => f.path === "node_modules")!.bytes);
    forgetFolders(dir);
    expect(await projectFolders("renamed", dir)).toEqual(fresh.map((f) => ({ ...f, project: "renamed" })));
  });

  it("adds up every project, passing over one it can't read", async () => {
    const a = gitProject();
    const all = await allProjectFolders([
      { name: "a", dir: a },
      { name: "gone", dir: path.join(root, "no-such-project") },
    ]);
    expect(new Set(all.map((f) => f.project))).toEqual(new Set(["a"]));
    expect(all.map((f) => f.bytes)).toEqual([...all.map((f) => f.bytes)].sort((x, y) => y - x));
  });
});

describe("removeFolders", () => {
  it("removes listed folders and refuses anything else", async () => {
    const dir = gitProject();
    const r = await removeFolders("app", dir, ["node_modules", "packages/ui/dist", "src", "out", "../elsewhere", "build"]);
    expect(r.removed).toBe(2);
    expect(r.failed.map((f) => f.item)).toEqual(["app: src", "app: out", "app: ../elsewhere", "app: build"]);
    expect(fs.existsSync(path.join(dir, "node_modules"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "packages", "ui", "dist"))).toBe(false);
    for (const kept of ["src/index.ts", "out/page.html", "build/keep.txt", ".next/cache.bin"]) expect(fs.existsSync(path.join(dir, kept))).toBe(true);
  });
});
