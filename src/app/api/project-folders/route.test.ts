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

import { DELETE, GET, POST } from "./route";

// Paths and settings are real, against temporary folders.
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workbench-api-project-folders-")));
const projects = path.join(root, "projects");
const library = path.join(root, "library");
const data = path.join(root, "data");
for (const dir of [path.join(projects, "web"), path.join(library, "www-goforth"), path.join(library, "web")]) fs.mkdirSync(dir, { recursive: true });
const settingsFile = path.join(data, "settings.json");
const saved = () => JSON.parse(fs.readFileSync(settingsFile, "utf-8"));

const url = "http://localhost:3000/api/project-folders";
const get = () => new NextRequest(url, { headers: { host: "localhost:3000" } });
const send = (method: "POST" | "DELETE", body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(url, {
    method,
    headers: { host: "localhost:3000", "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

beforeEach(() => {
  vi.stubEnv("WORKBENCH_DATA_DIR", data);
  vi.stubEnv("WORKBENCH_PROJECTS_DIR", projects);
  vi.stubEnv("WORKBENCH_API_TOKEN", "");
  fs.rmSync(data, { recursive: true, force: true });
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("/api/project-folders", () => {
  it("lists the main folder alone at first", async () => {
    const res = await GET(get());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([expect.objectContaining({ dir: projects, main: true, exists: true, projects: 1, hidden: 0, skipped: [] })]);
  });

  it("adds a folder: all its projects, a name the main folder has labelled with the folder", async () => {
    const res = await POST(send("POST", { dir: library }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      expect.objectContaining({ dir: projects, main: true, projects: 1, renamed: [] }),
      expect.objectContaining({ dir: library, main: false, exists: true, projects: 2, renamed: [{ folder: "web", name: "web (library)" }], skipped: [] }),
    ]);
    expect(saved().extraProjectDirs).toEqual([library]);
  });

  it("refuses a folder that overlaps a projects folder, or isn't one", async () => {
    for (const dir of [projects, path.join(projects, "web"), root, path.join(root, "missing"), "relative"]) {
      const res = await POST(send("POST", { dir }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toEqual(expect.any(String));
    }
    expect(fs.existsSync(settingsFile)).toBe(false);
  });

  it("removes an added folder, and only an added one", async () => {
    await POST(send("POST", { dir: library }));
    expect((await DELETE(send("DELETE", { dir: projects }))).status).toBe(400);
    const res = await DELETE(send("DELETE", { dir: library }));
    expect(res.status).toBe(200);
    expect(await res.json()).toHaveLength(1);
    expect(saved().extraProjectDirs).toBeUndefined();
    // The folder itself is untouched.
    expect(fs.existsSync(path.join(library, "www-goforth"))).toBe(true);
  });

  it("guards writes like every other route", async () => {
    expect((await POST(send("POST", { dir: library }, { host: "evil.example" }))).status).toBe(403);
    expect((await POST(send("POST", "dir=x", { "content-type": "text/plain" }))).status).toBe(415);
    expect((await POST(send("POST", "{not json"))).status).toBe(400);
  });
});
