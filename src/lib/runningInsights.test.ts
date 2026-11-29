import { describe, expect, it } from "vitest";
import { imageBase, lineKind, portNotes, serviceProblem } from "./runningInsights";
import type { ListeningPort, PortOwner } from "./types";

const svc = (over: Partial<Parameters<typeof serviceProblem>[0]>) => ({
  name: "worker",
  state: "running",
  health: null,
  exitCode: null,
  oomKilled: false,
  memoryLimit: null,
  ...over,
});

describe("serviceProblem", () => {
  it("is null for a running service, healthy or without a health check", () => {
    expect(serviceProblem(svc({}))).toBeNull();
    expect(serviceProblem(svc({ health: "healthy" }))).toBeNull();
    expect(serviceProblem(svc({ health: "starting" }))).toBeNull();
  });

  it("explains an out-of-memory kill, with the limit when the compose file sets one", () => {
    expect(serviceProblem(svc({ state: "exited", exitCode: 137, oomKilled: true, memoryLimit: 512 * 1024 ** 2 }))).toEqual({
      severity: "bad",
      text: "worker ran out of memory (its limit is 512 MiB) and Docker stopped it (exit 137).",
    });
    expect(serviceProblem(svc({ state: "exited", exitCode: 137, oomKilled: true }))?.text).toBe("worker ran out of memory and Docker stopped it (exit 137).");
  });

  it("explains a restart loop, from memory or a crash", () => {
    expect(serviceProblem(svc({ state: "restarting", oomKilled: true, memoryLimit: 2 * 1024 ** 3 }))?.text).toBe(
      "worker keeps running out of memory (its limit is 2.0 GiB) and restarting."
    );
    expect(serviceProblem(svc({ state: "restarting", exitCode: 1 }))?.text).toBe("worker keeps crashing and restarting (last exit code 1).");
    expect(serviceProblem(svc({ state: "restarting", exitCode: 0 }))?.text).toBe("worker keeps crashing and restarting.");
  });

  it("flags a failed exit but not a clean one", () => {
    expect(serviceProblem(svc({ state: "exited", exitCode: 2 }))).toEqual({ severity: "bad", text: "worker exited with code 2." });
    expect(serviceProblem(svc({ state: "exited", exitCode: 0 }))).toBeNull();
  });

  it("covers unhealthy, paused and dead", () => {
    expect(serviceProblem(svc({ health: "unhealthy" }))).toEqual({ severity: "bad", text: "worker is failing its health check." });
    expect(serviceProblem(svc({ state: "paused" }))?.severity).toBe("warn");
    expect(serviceProblem(svc({ state: "dead" }))?.severity).toBe("bad");
  });

  it("says nothing about a service that was never created", () => {
    expect(serviceProblem(svc({ state: "not created" }))).toBeNull();
  });
});

describe("imageBase", () => {
  it.each([
    ["postgres", "postgres"],
    ["postgres:17", "postgres"],
    ["bitnami/postgresql:16", "postgresql"],
    ["docker.io/library/redis:7@sha256:abc", "redis"],
    ["localhost:5000/team/api:dev", "api"],
  ])("%s → %s", (image, base) => {
    expect(imageBase(image)).toBe(base);
  });
});

const port = (n: number, owner: PortOwner, extra: Partial<ListeningPort> = {}): ListeningPort => ({
  port: n,
  addresses: ["127.0.0.1"],
  scope: "loopback",
  pid: null,
  process: null,
  startedAt: null,
  owner,
  url: null,
  ...extra,
});
const container = (project: string | null, service: string, image: string): PortOwner => ({
  kind: "container",
  project,
  container: `${project}-${service}-1`,
  image,
  stack: project,
  service,
  stackDir: "",
  health: null,
});
const dev = (project: string): PortOwner => ({ kind: "run", project, slot: "dev", task: "dev", script: null });

describe("portNotes", () => {
  const all: ListeningPort[] = [
    port(5434, container("links", "db", "postgres:16")),
    port(3000, dev("shop"), { url: "http://localhost:3000" }),
    port(5432, container("shop", "postgres", "postgres:17")),
    port(3001, container("links", "app", "links-app")),
    port(5433, container("billing", "postgres", "docker.io/library/postgres:17")),
    port(9000, container("analytics", "minio", "minio/minio"), { scope: "network", addresses: ["0.0.0.0"] }),
    port(4000, { kind: "process", project: null }),
    port(8000, { kind: "self" }),
    port(6000, container("stopped-project", "x", "postgres")),
    port(3003, { kind: "process", project: null }),
  ];
  const running = new Set(["shop", "links", "billing", "analytics"]);

  it("lists only the running projects' ports, in order, saying what holds each", () => {
    expect(portNotes(all, running).rows).toEqual([
      { port: 3000, url: "http://localhost:3000", project: "shop", what: "dev server", exposed: false },
      { port: 3001, url: null, project: "links", what: "app", exposed: false },
      { port: 5432, url: null, project: "shop", what: "postgres", exposed: false },
      { port: 5433, url: null, project: "billing", what: "postgres", exposed: false },
      { port: 5434, url: null, project: "links", what: "db", exposed: false },
      { port: 9000, url: null, project: "analytics", what: "minio", exposed: true },
    ]);
  });

  it("notices the same image run by several projects", () => {
    expect(portNotes(all, running).clusters).toEqual([{ image: "postgres", ports: [5432, 5433, 5434], projects: 3 }]);
  });

  it("finds the next free port in the 3000s, counting every listener", () => {
    expect(portNotes(all, running).nextFree3000).toBe(3002);
    expect(portNotes([port(3000, dev("shop")), port(3001, dev("other")), port(3002, { kind: "self" })], new Set(["shop"])).nextFree3000).toBe(3003);
  });

  it("skips the next-free note when no project uses the 3000s", () => {
    expect(portNotes([port(8080, dev("api"))], new Set(["api"])).nextFree3000).toBeNull();
  });

  it("names a script and an install by what they are", () => {
    const rows = portNotes(
      [
        port(6006, { kind: "run", project: "ui", slot: "script", task: "script", script: "storybook" }),
        port(7000, { kind: "run", project: "ui", slot: "dev", task: "install", script: null }),
        port(7001, { kind: "process", project: "ui" }, { process: "python3" }),
      ],
      new Set(["ui"])
    ).rows;
    expect(rows.map((r) => r.what)).toEqual(["script storybook", "installing", "python3"]);
  });
});

describe("lineKind", () => {
  it.each([
    ["<Error> Code: 241. Memory limit (total) exceeded", "error"],
    ["Killed", "error"],
    ["container exited with code 137 (out of memory)", "error"],
    ["Traceback (most recent call last):", "error"],
    ["FATAL:  password authentication failed", "error"],
    ["WARN  clickhouse query took 9.8 s", "warn"],
    ["<Warning> MemoryTracker: usage 1.79 GiB", "warn"],
    ["GET /products 200 in 41ms", "info"],
    ["exited with code 0", "info"],
    ["no errors found", "info"],
  ])("%s → %s", (text, kind) => {
    expect(lineKind(text)).toBe(kind);
  });
});
