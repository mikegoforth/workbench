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

import { GET, POST } from "./route";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workbench-api-recent-")));
const projects = path.join(root, "projects");
const data = path.join(root, "data");
for (const name of ["alpha", "beta"]) fs.mkdirSync(path.join(projects, name), { recursive: true });

const url = "http://localhost:3000/api/recent";
const get = () => new NextRequest(url, { headers: { host: "localhost:3000" } });
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(url, {
    method: "POST",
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

describe("/api/recent", () => {
  it("starts empty", async () => {
    expect(await (await GET(get())).json()).toEqual([]);
  });

  it("puts the project just opened first, each project once", async () => {
    await POST(post({ project: "alpha" }));
    await POST(post({ project: "beta" }));
    const res = await POST(post({ project: "alpha" }));
    expect(res.status).toBe(200);
    expect((await res.json()).map((r: { name: string }) => r.name)).toEqual(["alpha", "beta"]);
    expect((await (await GET(get())).json()).map((r: { name: string }) => r.name)).toEqual(["alpha", "beta"]);
  });

  it("refuses a name that isn't a project", async () => {
    for (const project of ["missing", "../data", "", 7, null]) {
      expect((await POST(post({ project }))).status).toBe(400);
    }
  });

  it("guards writes like every other route", async () => {
    expect((await POST(post({ project: "alpha" }, { host: "evil.example" }))).status).toBe(403);
    expect((await POST(post("project=alpha", { "content-type": "text/plain" }))).status).toBe(415);
  });
});
