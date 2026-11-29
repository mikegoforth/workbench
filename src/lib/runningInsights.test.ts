import { describe, expect, it } from "vitest";
import { imageBase, portNotes } from "./runningInsights";
import type { ListeningPort, PortOwner } from "./types";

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

