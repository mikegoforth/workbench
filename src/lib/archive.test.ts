import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { archiveName, deleteArchive, listArchives, archiveDir, archiveEntries, archiveProject, restoreProject, restoreTarget } from "./archive";

// Real tar and git, on throwaway projects in the system temp folder; the
// projects folder (and with it .archived/) is pointed there too.

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workbench-archive-")));
const projects = path.join(root, "projects");
const env = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "t@example.com", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: path.join(root, "none") };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: { ...process.env, ...env }, stdio: "pipe" });
const write = (file: string, text = "x") => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** A git project with source, an ignored .env, a committed dist, node_modules and .next (ignored), and an uncommitted file. */
function makeProject(name: string) {
  const dir = path.join(projects, name);
  write(path.join(dir, "src", "index.ts"), "export {};");
  write(path.join(dir, ".gitignore"), "node_modules/\n.next/\n.env\n");
  write(path.join(dir, ".env"), "SECRET=1");
  write(path.join(dir, "dist", "kept.js"), "committed build");
  write(path.join(dir, "node_modules", "pkg", "index.js"), "dep");
  write(path.join(dir, ".next", "cache", "x"), "build");
  fs.mkdirSync(path.join(dir, "empty-folder"));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "first");
  write(path.join(dir, "notes.md"), "uncommitted");
  return dir;
}

beforeEach(() => {
  fs.rmSync(projects, { recursive: true, force: true });
  fs.mkdirSync(projects, { recursive: true });
  vi.stubEnv("WORKBENCH_PROJECTS_DIR", projects);
  vi.stubEnv("WORKBENCH_DATA_DIR", path.join(root, "data"));
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("archiveEntries", () => {
  it("lists every entry, folders included, without the excluded folders", async () => {
    const dir = makeProject("app");
    const list = await archiveEntries(dir, ["node_modules", ".next"]);
    expect(list).toEqual(expect.arrayContaining(["src", "src/index.ts", ".env", "dist", "dist/kept.js", "empty-folder", "notes.md", ".git"]));
    expect(list.some((e) => e.startsWith("node_modules") || e.startsWith(".next"))).toBe(false);
  });

  it.skipIf(process.platform === "win32")("keeps a symlink as itself, never what it points to", async () => {
    const dir = makeProject("app");
    fs.symlinkSync(root, path.join(dir, "link"));
    const list = await archiveEntries(dir, []);
    expect(list).toContain("link");
    expect(list.some((e) => e.startsWith("link/"))).toBe(false);
  });
});

describe("archiveName", () => {
  const day = new Date("2026-11-29T10:00:00Z");
  it("uses the folder's name, then the date, then a number", () => {
    expect(archiveName("app", () => false, day)).toBe("app.tar.gz");
    expect(archiveName("app", (n) => n === "app.tar.gz", day)).toBe("app-2026-11-29.tar.gz");
    expect(archiveName("app", (n) => n !== "app-2026-11-29-3.tar.gz", day)).toBe("app-2026-11-29-3.tar.gz");
    expect(() => archiveName("app", () => true, day)).toThrow(/Too many/);
  });
});

describe("archiving and restoring", () => {
  it("archives all but what the project can make again, removes the folder, and restores it", async () => {
    const dir = makeProject("app");
    const file = await archiveProject("app", dir);
    expect(file).toBe("app.tar.gz");
    expect(fs.existsSync(dir)).toBe(false);
    expect(fs.readdirSync(archiveDir()).sort()).toEqual(["app.tar.gz", "app.tar.gz.json"]);

    expect(listArchives()).toEqual([{ file: "app.tar.gz", project: "app", from: expect.stringMatching(/projects[\\/]app$/), bytes: expect.any(Number), archivedAt: expect.any(String) }]);

    const back = await restoreProject("app.tar.gz");
    expect(back).toBe(dir);
    expect(fs.readFileSync(path.join(dir, "src", "index.ts"), "utf-8")).toBe("export {};");
    expect(fs.readFileSync(path.join(dir, ".env"), "utf-8")).toBe("SECRET=1");
    expect(fs.readFileSync(path.join(dir, "notes.md"), "utf-8")).toBe("uncommitted");
    expect(fs.existsSync(path.join(dir, "dist", "kept.js"))).toBe(true);
    expect(fs.statSync(path.join(dir, "empty-folder")).isDirectory()).toBe(true);
    expect(fs.existsSync(path.join(dir, "node_modules"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".next"))).toBe(false);
    // The repo works: history and the uncommitted file are both there.
    expect(git(dir, "log", "--format=%s").toString().trim()).toBe("first");
    expect(git(dir, "status", "--porcelain").toString()).toMatch(/notes\.md/);
    expect(listArchives()).toEqual([]);
  });

  it("keeps the folder when tar fails", async () => {
    const dir = makeProject("app");
    vi.stubEnv("WORKBENCH_PROJECTS_DIR", path.join(root, "nowhere", "projects"));
    // .archived can't be made inside a file.
    fs.writeFileSync(path.join(root, "nowhere"), "a file, not a folder");
    await expect(archiveProject("app", dir)).rejects.toThrow();
    expect(fs.existsSync(path.join(dir, "src", "index.ts"))).toBe(true);
    fs.rmSync(path.join(root, "nowhere"));
  });

  it("won't archive an empty folder", async () => {
    const dir = path.join(projects, "empty");
    fs.mkdirSync(dir);
    await expect(archiveProject("empty", dir)).rejects.toThrow(/nothing to archive/);
    expect(fs.existsSync(dir)).toBe(true);
  });

  it("names a second archive of the same folder apart", async () => {
    await archiveProject("app", makeProject("app"));
    await archiveProject("app", makeProject("app"));
    expect(listArchives().map((p) => p.file).sort()).toEqual(["app-" + new Date().toISOString().slice(0, 10) + ".tar.gz", "app.tar.gz"].sort());
  });

  it("won't restore over a folder that's there", async () => {
    const dir = makeProject("app");
    await archiveProject("app", dir);
    fs.mkdirSync(dir);
    await expect(restoreProject("app.tar.gz")).rejects.toThrow(/already exists/);
    expect(listArchives()).toHaveLength(1);
  });

  it("restores into the main projects folder when the old place isn't a projects folder", async () => {
    const dir = makeProject("app");
    await archiveProject("app", dir);
    const meta = path.join(archiveDir(), "app.tar.gz.json");
    fs.writeFileSync(meta, JSON.stringify({ ...JSON.parse(fs.readFileSync(meta, "utf-8")), folder: path.join(root, "elsewhere", "app") }));
    expect(restoreTarget(path.join(archiveDir(), "app.tar.gz"))).toBe(path.join(projects, "app"));
    fs.rmSync(meta);
    expect(restoreTarget(path.join(archiveDir(), "app.tar.gz"))).toBe(path.join(projects, "app"));
    expect(listArchives()[0]).toMatchObject({ project: "app", from: null });
  });

  it("deletes an archive, and only ones in .archived", async () => {
    await archiveProject("app", makeProject("app"));
    for (const bad of ["../app.tar.gz", "app.zip", "nope.tar.gz", 7, ".hidden.tar.gz", "a\\b.tar.gz"]) await expect(deleteArchive(bad)).rejects.toThrow();
    await deleteArchive("app.tar.gz");
    expect(fs.readdirSync(archiveDir())).toEqual([]);
  });

  it("has nothing archived before anything is", () => {
    expect(listArchives()).toEqual([]);
  });
});
