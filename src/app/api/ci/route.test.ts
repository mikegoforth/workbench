import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The CI calls are mocked: no gh runs. The guard and the run checks (parseRun) are real.
const ci = vi.hoisted(() => ({ ciStatus: vi.fn(), rerunFailed: vi.fn(), failedLog: vi.fn() }));
vi.mock("@/lib/ci", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/ci")>()), ...ci }));

import { CiError } from "@/lib/ci";
import { GET as getLog } from "./log/route";
import { GET, POST } from "./route";

const get = (path: string, host = "localhost:3000") => new NextRequest(`http://localhost:3000${path}`, { headers: { host } });

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest("http://localhost:3000/api/ci", {
    method: "POST",
    headers: { host: "localhost:3000", "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("WORKBENCH_API_TOKEN", "");
});

describe("GET /api/ci", () => {
  it("returns CI, fresh on request", async () => {
    ci.ciStatus.mockResolvedValue({ viewer: "me", targets: [], warning: null, fetchedAt: "2026-11-28T00:00:00Z" });
    const res = await GET(get("/api/ci?fresh=1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ viewer: "me" });
    expect(ci.ciStatus).toHaveBeenCalledWith({ fresh: true });
  });

  it("is only available from localhost", async () => {
    const res = await GET(get("/api/ci", "evil.example"));
    expect(res.status).toBe(403);
    expect(ci.ciStatus).not.toHaveBeenCalled();
  });

  it("explains a gh failure", async () => {
    ci.ciStatus.mockRejectedValue(new CiError(401, "signed-out", "GitHub CLI isn't signed in"));
    const res = await GET(get("/api/ci"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "GitHub CLI isn't signed in", reason: "signed-out" });
  });
});

describe("POST /api/ci (re-run)", () => {
  it("re-runs a run's failed jobs", async () => {
    ci.rerunFailed.mockResolvedValue(undefined);
    const res = await POST(post({ action: "rerun", repo: "acme/web", run: 555 }));
    expect(res.status).toBe(200);
    expect(ci.rerunFailed).toHaveBeenCalledWith("acme/web", 555);
  });

  it("needs a JSON request", async () => {
    const res = await POST(post({ action: "rerun", repo: "acme/web", run: 555 }, { "content-type": "text/plain" }));
    expect(res.status).toBe(415);
    expect(ci.rerunFailed).not.toHaveBeenCalled();
  });

  it.each([
    [{ action: "delete", repo: "acme/web", run: 555 }],
    [{ action: "rerun", repo: "acme/web; rm -rf ~", run: 555 }],
    [{ action: "rerun", repo: "acme/web", run: "555 --repo other/x" }],
    [{ action: "rerun", repo: "acme/web" }],
    ["not json"],
  ])("refuses %j", async (body) => {
    const res = await POST(post(body));
    expect(res.status).toBe(400);
    expect(ci.rerunFailed).not.toHaveBeenCalled();
  });

  it("says when the run isn't a failing one it knows", async () => {
    ci.rerunFailed.mockRejectedValue(new CiError(404, "unknown-run", "That isn't a failing run in the latest CI. Refresh and try again."));
    const res = await POST(post({ action: "rerun", repo: "acme/web", run: 1 }));
    expect(res.status).toBe(404);
    expect((await res.json()).reason).toBe("unknown-run");
  });
});

describe("GET /api/ci/log", () => {
  it("returns a failing run's log", async () => {
    ci.failedLog.mockResolvedValue({ groups: [{ job: "test", step: "Run tests", lines: ["boom"], omitted: 0 }] });
    const res = await getLog(get("/api/ci/log?repo=acme/web&run=555"));
    expect(res.status).toBe(200);
    expect(ci.failedLog).toHaveBeenCalledWith("acme/web", 555);
  });

  it.each(["?repo=acme/web", "?repo=../x&run=1", "?repo=acme/web&run=abc", ""])("refuses %j", async (query) => {
    const res = await getLog(get(`/api/ci/log${query}`));
    expect(res.status).toBe(400);
    expect(ci.failedLog).not.toHaveBeenCalled();
  });

  it("says when the logs have expired", async () => {
    ci.failedLog.mockRejectedValue(new CiError(410, "expired", "GitHub no longer has this run's logs."));
    const res = await getLog(get("/api/ci/log?repo=acme/web&run=555"));
    expect(res.status).toBe(410);
    expect((await res.json()).reason).toBe("expired");
  });

  it("is only available from localhost", async () => {
    const res = await getLog(get("/api/ci/log?repo=acme/web&run=555", "192.168.1.5:3000"));
    expect(res.status).toBe(403);
  });
});
