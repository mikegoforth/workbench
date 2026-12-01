import fs from "fs";
import os from "os";
import path from "path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// connection() needs a live Next request scope; here it only marks the route dynamic.
const next = vi.hoisted(() => ({ connection: vi.fn(async () => undefined) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: next.connection,
}));

// The cleanup modules are stubbed (each has its own tests against real
// docker output, git, folders and tar); this checks the route: what it reads,
// what it lets through, and what it refuses. Project names resolve for real,
// against a temporary projects folder.
const lib = vi.hoisted(() => ({
  dockerLeftovers: vi.fn(async () => ({ docker: { state: "running" }, containers: [], images: [], volumes: [], buildCache: { bytes: 0, entries: 0 } })),
  removeDockerLeftovers: vi.fn(async () => ({ removed: 2, failed: [] })),
  allGitLeftovers: vi.fn(async () => [{ project: "alpha", base: "main", branches: [], stashes: [] }]),
  removeGitLeftovers: vi.fn(async () => ({ removed: 1, failed: [] })),
  allProjectFolders: vi.fn(async () => [{ project: "alpha", path: "node_modules", kind: "Dependencies", rebuild: "npm install", bytes: 5 }]),
  forgetFolders: vi.fn(),
  removeFolders: vi.fn(async (_p: string, _d: string, rels: string[]) => ({ removed: rels.length, failed: [] })),
  runningProjects: vi.fn(async () => ({ projects: [] as { name: string; ports: number[] }[], problems: {}, docker: { state: "running" } })),
  listPorts: vi.fn(async () => ({ ports: [] as { owner: Record<string, unknown> }[] })),
  listArchives: vi.fn(() => [{ file: "old.tar.gz", project: "old", from: "old", bytes: 9, archivedAt: "2026-11-01T00:00:00Z" }]),
  archiveProject: vi.fn<(project: string, dir: string) => Promise<string>>(async () => "alpha.tar.gz"),
  restoreProject: vi.fn(async () => "/somewhere"),
  deleteArchive: vi.fn(async () => undefined),
}));
vi.mock("@/lib/cleanupDocker", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/cleanupDocker")>()), dockerLeftovers: lib.dockerLeftovers, removeDockerLeftovers: lib.removeDockerLeftovers }));
vi.mock("@/lib/cleanupGit", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/cleanupGit")>()), allGitLeftovers: lib.allGitLeftovers, removeGitLeftovers: lib.removeGitLeftovers }));
vi.mock("@/lib/cleanupDisk", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/cleanupDisk")>()), allProjectFolders: lib.allProjectFolders, forgetFolders: lib.forgetFolders, removeFolders: lib.removeFolders }));
vi.mock("@/lib/devenv", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/devenv")>()), runningProjects: lib.runningProjects }));
vi.mock("@/lib/ports", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/ports")>()), listPorts: lib.listPorts }));
vi.mock("@/lib/archive", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/archive")>()), listArchives: lib.listArchives, archiveProject: lib.archiveProject, restoreProject: lib.restoreProject, deleteArchive: lib.deleteArchive }));

import { GET, POST } from "./route";
import { ArchiveError } from "@/lib/archive";
import { clearReads } from "@/lib/cleanupCache";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workbench-api-cleanup-")));
const projects = path.join(root, "projects");
for (const p of ["alpha", "beta"]) fs.mkdirSync(path.join(projects, p), { recursive: true });

const get = (query: string) => new NextRequest(`http://localhost:3000/api/cleanup${query}`, { headers: { host: "localhost:3000" } });
const post = (body: unknown) =>
  new NextRequest("http://localhost:3000/api/cleanup", {
    method: "POST",
    headers: { host: "localhost:3000", "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

beforeEach(() => {
  clearReads();
  for (const fn of Object.values(lib)) fn.mockClear();
  vi.stubEnv("WORKBENCH_PROJECTS_DIR", projects);
  vi.stubEnv("WORKBENCH_DATA_DIR", path.join(root, "data"));
  vi.stubEnv("WORKBENCH_API_TOKEN", "");
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("GET /api/cleanup", () => {
  it("reads each section", async () => {
    expect(await (await GET(get("?section=docker"))).json()).toMatchObject({ docker: { state: "running" } });
    expect(await (await GET(get("?section=git"))).json()).toMatchObject({ projects: [{ project: "alpha", base: "main", branches: [], stashes: [] }] });
    expect(await (await GET(get("?section=disk"))).json()).toMatchObject({ folders: [{ project: "alpha" }], measuredAt: expect.any(String) });
    expect(await (await GET(get("?section=archived"))).json()).toMatchObject({ archives: [{ file: "old.tar.gz" }], dir: expect.stringMatching(/\.archived$/) });
  });

  it("adds the sections up for the Dashboard's tile", async () => {
    lib.dockerLeftovers.mockResolvedValueOnce({
      docker: { state: "running" },
      containers: [{ bytes: 1 }],
      images: [{ bytes: 10 }, { bytes: 20 }],
      volumes: [{ bytes: 100 }],
      buildCache: { bytes: 1000, entries: 3 },
    } as never);
    lib.allGitLeftovers.mockResolvedValueOnce([{ project: "alpha", base: "main", branches: [{}, {}], stashes: [{}] }] as never);
    expect(await (await GET(get("?section=summary"))).json()).toEqual({ bytes: 1136, docker: 1131, folders: 5, gitItems: 3, archives: 1, measuredAt: expect.any(String), refreshing: false });
    // Docker down: its share is unknown, not zero.
    clearReads();
    lib.dockerLeftovers.mockResolvedValueOnce({ docker: { state: "stopped" }, containers: [], images: [], volumes: [], buildCache: { bytes: 0, entries: 0 } } as never);
    expect(await (await GET(get("?section=summary"))).json()).toMatchObject({ bytes: 5, docker: null });
  });

  it("answers again from what it read, saying when, until asked for a fresh read", async () => {
    const first = await (await GET(get("?section=git"))).json();
    expect(first).toMatchObject({ measuredAt: expect.any(String), refreshing: false });
    await GET(get("?section=git"));
    expect(lib.allGitLeftovers).toHaveBeenCalledTimes(1);
    await GET(get("?section=git&fresh=1"));
    expect(lib.allGitLeftovers).toHaveBeenCalledTimes(2);
  });

  it("scans every project folder, measuring again only when asked", async () => {
    await GET(get("?section=disk"));
    expect(lib.allProjectFolders).toHaveBeenLastCalledWith(expect.arrayContaining([{ name: "alpha", dir: path.join(projects, "alpha") }]), false);
    await GET(get("?section=disk&fresh=1"));
    expect(lib.allProjectFolders).toHaveBeenLastCalledWith(expect.any(Array), true);
  });

  it("refuses an unknown section, and says when a read fails", async () => {
    expect((await GET(get("?section=everything"))).status).toBe(400);
    lib.allGitLeftovers.mockRejectedValueOnce(new Error("git broke"));
    const res = await GET(get("?section=git"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "git broke" });
  });

  it("refuses requests from other sites", async () => {
    const res = await GET(new NextRequest("http://localhost:3000/api/cleanup?section=git", { headers: { host: "evil.example" } }));
    expect(res.status).toBe(403);
  });
});

describe("POST /api/cleanup", () => {
  it("removes Docker leftovers and returns the section read again", async () => {
    const res = await POST(post({ section: "docker", images: ["sha256:a"], buildCache: true }));
    expect(await res.json()).toMatchObject({ result: { removed: 2, failed: [] }, data: { docker: { state: "running" } } });
    expect(lib.removeDockerLeftovers).toHaveBeenCalledWith({ containers: [], images: ["sha256:a"], volumes: [], buildCache: true });
  });

  it("removes git leftovers per project, never outside the projects folders", async () => {
    const res = await POST(post({ section: "git", projects: [{ project: "alpha", branches: ["done"] }, { project: "../etc", branches: ["x"] }] }));
    const body = await res.json();
    expect(body.result).toEqual({ removed: 1, failed: [{ item: "../etc", error: "Project not found" }] });
    expect(lib.removeGitLeftovers).toHaveBeenCalledWith("alpha", path.join(projects, "alpha"), ["done"], []);
  });

  it("removes folders, but none of a running project's", async () => {
    lib.runningProjects.mockResolvedValueOnce({ projects: [{ name: "beta", ports: [] }], problems: {}, docker: { state: "running" } });
    lib.listPorts.mockResolvedValueOnce({ ports: [{ owner: { kind: "process", project: "alpha" } }] });
    const res = await POST(post({ section: "disk", folders: [{ project: "alpha", path: "node_modules" }, { project: "beta", path: "dist" }] }));
    expect((await res.json()).result.failed).toEqual([
      { item: "alpha: node_modules", error: "alpha is running. Stop it first." },
      { item: "beta: dist", error: "beta is running. Stop it first." },
    ]);
    expect(lib.removeFolders).not.toHaveBeenCalled();

    const ok = await POST(post({ section: "disk", folders: [{ project: "alpha", path: "node_modules" }, { project: "alpha", path: ".next" }, { project: "nope", path: "x" }] }));
    expect((await ok.json()).result).toEqual({ removed: 2, failed: [{ item: "nope", error: "Project not found" }] });
    expect(lib.forgetFolders).toHaveBeenCalledWith(path.join(projects, "alpha"));
    expect(lib.removeFolders).toHaveBeenCalledWith("alpha", path.join(projects, "alpha"), ["node_modules", ".next"]);
  });

  it("archives projects that aren't running, and reports what couldn't be", async () => {
    lib.runningProjects.mockResolvedValueOnce({ projects: [{ name: "beta", ports: [] }], problems: {}, docker: { state: "running" } });
    lib.archiveProject.mockImplementation(async (p: string) => {
      if (p === "alpha") return "alpha.tar.gz";
      throw new ArchiveError("no");
    });
    const res = await POST(post({ section: "archive", projects: ["alpha", "beta", "ghost"] }));
    const body = await res.json();
    expect(body.result).toEqual({
      removed: 1,
      failed: [
        { item: "beta", error: "beta is running. Stop it first." },
        { item: "ghost", error: "Project not found" },
      ],
    });
    expect(body.data).toMatchObject({ archives: [{ file: "old.tar.gz" }] });
    expect(lib.archiveProject).toHaveBeenCalledTimes(1);
  });

  it("restores and deletes archives, one result each", async () => {
    lib.restoreProject.mockRejectedValueOnce(new ArchiveError("already exists", 409));
    const res = await POST(post({ section: "restore", files: ["a.tar.gz", "b.tar.gz"] }));
    expect((await res.json()).result).toEqual({ removed: 1, failed: [{ item: "a.tar.gz", error: "already exists" }] });
    const del = await POST(post({ section: "archived", files: ["old.tar.gz"] }));
    expect((await del.json()).result).toEqual({ removed: 1, failed: [] });
    expect(lib.deleteArchive).toHaveBeenCalledWith("old.tar.gz");
  });

  it.each([
    ["not JSON", "{"],
    ["no section", {}],
    ["an unknown section", { section: "everything" }],
    ["docker lists that aren't lists", { section: "docker", images: "all" }],
    ["git without a list", { section: "git", projects: "alpha" }],
    ["git with a bad entry", { section: "git", projects: [{ project: 1 }] }],
    ["disk without a list", { section: "disk" }],
    ["disk with a bad entry", { section: "disk", folders: [{ project: "alpha" }] }],
    ["archive with nothing", { section: "archive", projects: [] }],
    ["restore with nothing", { section: "restore" }],
    ["too many items", { section: "archive", projects: Array.from({ length: 501 }, (_, i) => `p${i}`) }],
  ])("refuses %s", async (_what, body) => {
    const res = await POST(post(body));
    expect(res.status).toBe(400);
    expect(lib.removeDockerLeftovers).not.toHaveBeenCalled();
    expect(lib.archiveProject).not.toHaveBeenCalled();
  });

  it("says when a removal fails outright", async () => {
    lib.removeDockerLeftovers.mockRejectedValueOnce(new Error("Docker isn't running"));
    const res = await POST(post({ section: "docker", buildCache: true }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Docker isn't running" });
  });

  it("refuses a write that isn't JSON, which a page on another site could send without asking", async () => {
    const res = await POST(new NextRequest("http://localhost:3000/api/cleanup", { method: "POST", headers: { host: "localhost:3000", "content-type": "text/plain" }, body: JSON.stringify({ section: "archive", projects: ["alpha"] }) }));
    expect(res.status).toBe(415);
    expect(lib.archiveProject).not.toHaveBeenCalled();
  });
});
