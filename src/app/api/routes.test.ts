import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Every API route checks who's calling before it does anything else, on its
// own as well as behind the proxy (src/proxy.ts): a request for another host,
// or without the desktop app's token, gets 403, and a write that isn't JSON
// gets 415. Routes are found on disk, so a new one is covered the moment it's
// added. Commands are switched off: a route that ran anything before its guard
// fails here instead of running it.

const { noCommands } = vi.hoisted(() => ({
  noCommands: async (importOriginal: () => Promise<typeof import("child_process")>) => {
    const off = () => {
      throw new Error("A route ran a command before checking who's calling");
    };
    const actual = await importOriginal();
    const util = await import("util");
    const execFile = Object.assign(off, { [util.promisify.custom]: off });
    const blocked = { exec: off, execSync: off, execFile, execFileSync: off, spawn: off, spawnSync: off, fork: off };
    return { ...actual, ...blocked, default: { ...actual, ...blocked } };
  },
}));
vi.mock("child_process", noCommands);
vi.mock("node:child_process", noCommands);
// Some routes start with `await connection()` (where Next's build-time prerender stops); outside a
// real request it throws. It only marks the route as dynamic, so a stand-in that resolves is enough.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => undefined,
}));

const API = path.dirname(fileURLToPath(import.meta.url));
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;
const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function routeFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? routeFiles(p) : e.name === "route.ts" ? [p] : [];
  });
}

/** [route, method, file] for every handler a route file exports. */
const handlers = routeFiles(API).flatMap((file) => {
  const source = fs.readFileSync(file, "utf8");
  const route = `/api/${path.relative(API, path.dirname(file)).split(path.sep).join("/")}`;
  return METHODS.filter((m) => new RegExp(`export\\s+(async\\s+)?function\\s+${m}\\b|export\\s+const\\s+${m}\\b`).test(source)).map((m) => [route, m, file] as const);
});
const writes = handlers.filter(([, m]) => WRITES.has(m));

type Handler = (request: NextRequest) => Promise<Response> | Response;
const handler = async (file: string, method: string) => (await import(file))[method] as Handler;

const request = (route: string, method: string, headers: Record<string, string>) =>
  new NextRequest(`http://${headers.host}${route}`, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : "{}" });

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workbench-api-guard-")));

beforeEach(() => {
  // Somewhere harmless, should anything look.
  vi.stubEnv("WORKBENCH_PROJECTS_DIR", tmp);
  vi.stubEnv("WORKBENCH_DATA_DIR", path.join(tmp, "data"));
  vi.stubEnv("WORKBENCH_API_TOKEN", "");
});

describe("every API route", () => {
  it("is found", () => {
    // A floor, so a broken search can't pass by finding nothing.
    expect(handlers.length).toBeGreaterThanOrEqual(30);
    expect(writes.length).toBeGreaterThanOrEqual(12);
  });

  it.each(handlers)("%s %s refuses another host", async (route, method, file) => {
    const res = await (await handler(file, method))(request(route, method, { host: "evil.example", "content-type": "application/json" }));
    expect(res.status).toBe(403);
  });

  it.each(handlers)("%s %s refuses a caller without the desktop app's token", async (route, method, file) => {
    vi.stubEnv("WORKBENCH_API_TOKEN", "launch-secret");
    const res = await (await handler(file, method))(request(route, method, { host: "127.0.0.1:3000", "content-type": "application/json" }));
    expect(res.status).toBe(403);
  });

  it.each(writes)("%s %s refuses a write that isn't JSON", async (route, method, file) => {
    const res = await (await handler(file, method))(request(route, method, { host: "localhost:3000", "content-type": "text/plain" }));
    expect(res.status).toBe(415);
  });
});
