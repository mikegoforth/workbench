import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "./proxy";

const request = (method: string, headers: Record<string, string>, url = "http://localhost:3000/api/projects") =>
  new NextRequest(url, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : "{}" });

beforeEach(() => {
  vi.stubEnv("WORKBENCH_API_TOKEN", "");
});

describe("proxy", () => {
  it("only runs for API routes", () => {
    expect(config.matcher).toBe("/api/:path*");
  });

  it("passes a localhost request on", () => {
    const res = proxy(request("GET", { host: "localhost:3000" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("refuses a request for another host", () => {
    const res = proxy(request("GET", { host: "evil.example" }, "http://evil.example/api/projects"));
    expect(res.status).toBe(403);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("passes a JSON %s on", (method) => {
    const res = proxy(request(method, { host: "localhost:3000", "content-type": "application/json; charset=utf-8" }));
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  // What a form or fetch on another website can send to localhost without a CORS preflight.
  it.each([
    ["POST", "text/plain"],
    ["POST", "application/x-www-form-urlencoded"],
    ["POST", "multipart/form-data; boundary=x"],
    ["PUT", "text/plain"],
    ["DELETE", ""],
  ])("refuses a %s sent as %j, whatever the route", (method, type) => {
    const res = proxy(request(method, { host: "localhost:3000", ...(type ? { "content-type": type } : {}) }, "http://localhost:3000/api/some-new-route"));
    expect(res.status).toBe(415);
  });

  it("refuses the desktop app's API without its token", () => {
    vi.stubEnv("WORKBENCH_API_TOKEN", "launch-secret");
    expect(proxy(request("GET", { host: "127.0.0.1:3000" })).status).toBe(403);
    expect(proxy(request("GET", { host: "127.0.0.1:3000", "x-workbench-token": "launch-secret" })).headers.get("x-middleware-next")).toBe("1");
  });
});
