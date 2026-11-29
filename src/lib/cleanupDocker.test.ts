import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Container } from "./docker";

// cleanupDocker.ts runs docker through promisify(execFile); the mock answers
// promisify's custom hook, so no real docker ever runs. dockerSnapshot (the
// `docker ps -a` list) is stubbed with the containers each test sets.
type Exec = (cmd: string, args: string[], opts: Record<string, unknown>) => Promise<{ stdout: string; stderr: string }>;
const exec = vi.hoisted(() => vi.fn<Exec>());
vi.mock("child_process", async () => {
  const { promisify: p } = await import("util");
  const execFile = Object.assign(() => {
    throw new Error("execFile called without promisify");
  }, { [p.custom]: exec });
  return { execFile, default: { execFile } };
});
const snap = vi.hoisted(() => ({
  daemon: { state: "running", message: null, app: "Docker" } as { state: string; message: string | null; app: string | null },
  containers: [] as Container[],
  invalidated: 0,
}));
vi.mock("./docker", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./docker")>()),
  dockerSnapshot: async () => ({ daemon: snap.daemon, containers: snap.containers }),
  invalidateDocker: () => {
    snap.invalidated += 1;
  },
}));

import { dockerLeftovers, dockerRemoval, dockerSize, dockerTime, parseLabels, parseLeftovers, removeDockerLeftovers } from "./cleanupDocker";

const container = (over: Partial<Container>): Container => ({
  id: "c".repeat(64),
  name: "app-1",
  image: "app:latest",
  state: "exited",
  health: null,
  exitCode: 0,
  oomKilled: false,
  startedAt: null,
  finishedAt: "2026-10-01T00:00:00.000Z",
  ports: [],
  stack: "shop",
  service: "app",
  workingDir: "/projects/shop",
  configFiles: [],
  project: "shop",
  ...over,
});

const IMG_A = `sha256:${"a".repeat(64)}`;
const IMG_B = `sha256:${"b".repeat(64)}`;
const IMG_USED = `sha256:${"u".repeat(64)}`;
const ANON = "f".repeat(64);

/** `docker system df -v --format {{json .}}`, shaped like Docker 29's. */
const VERBOSE = JSON.stringify({
  Images: [
    { Containers: "0", CreatedAt: "2026-11-07 16:00:46 -0800 PST", ID: IMG_A, Repository: "node", Tag: "22", Size: "349MB", UniqueSize: "348.6MB" },
    { Containers: "0", CreatedAt: "2026-11-07 16:00:46 -0800 PST", ID: IMG_A, Repository: "node", Tag: "lts", Size: "349MB", UniqueSize: "348.6MB" },
    { Containers: "0", CreatedAt: "2026-01-02 03:04:05 +0000 UTC", ID: IMG_B, Repository: "<none>", Tag: "<none>", Size: "1.2GB", UniqueSize: "1.2GB" },
    { Containers: "2", ID: IMG_USED, Repository: "postgres", Tag: "17", Size: "425MB", UniqueSize: "412MB" },
    { Containers: "N/A", ID: "sha256:unknown", Repository: "odd", Tag: "1", Size: "1MB" },
  ],
  Containers: [{ ID: "c".repeat(64), Size: "2.6MB (virtual 425MB)" }],
  Volumes: [
    { Name: "shop_db-data", Links: "0", Size: "478MB", Labels: "com.docker.compose.project=shop,com.docker.compose.version=2.40.0,com.docker.compose.volume=db-data" },
    { Name: ANON, Links: "0", Size: "601.9MB", Labels: "com.docker.volume.anonymous=" },
    { Name: "hand-made", Links: "0", Size: "1kB", Labels: "" },
    { Name: "in-use", Links: "1", Size: "9GB", Labels: "" },
  ],
  BuildCache: [
    { ID: "x1", InUse: "false", Size: "13.6MB" },
    { ID: "x2", InUse: "true", Size: "1MB" },
    { ID: "x3", InUse: "false", Size: "2MB" },
  ],
});
const SUMMARY = [
  { Type: "Images", Reclaimable: "12.09GB (68%)" },
  { Type: "Build Cache", Reclaimable: "19.72GB" },
]
  .map((r) => JSON.stringify(r))
  .join("\n");

function answer(over: (args: string[]) => { stdout?: string; error?: Error } | undefined = () => undefined) {
  exec.mockImplementation(async (_cmd, args) => {
    const o = over(args);
    if (o?.error) throw o.error;
    if (o?.stdout !== undefined) return { stdout: o.stdout, stderr: "" };
    if (args.join(" ") === "system df -v --format {{json .}}") return { stdout: VERBOSE, stderr: "" };
    if (args.join(" ") === "system df --format {{json .}}") return { stdout: SUMMARY, stderr: "" };
    return { stdout: "", stderr: "" };
  });
}
const removals = () => exec.mock.calls.map(([, args]) => args.join(" ")).filter((a) => !a.startsWith("system df"));

beforeEach(() => {
  exec.mockReset();
  answer();
  snap.daemon = { state: "running", message: null, app: "Docker" };
  snap.containers = [container({}), container({ id: "r".repeat(64), name: "db-1", state: "running", stack: "shop", project: "shop" })];
  snap.invalidated = 0;
});

describe("reading Docker's output", () => {
  it("reads its decimal sizes", () => {
    expect(dockerSize("62.07MB")).toBe(62_070_000);
    expect(dockerSize("1.28GB")).toBe(1_280_000_000);
    expect(dockerSize("327.3kB")).toBe(327_300);
    expect(dockerSize("0B")).toBe(0);
    expect(dockerSize("2.6MB (virtual 425MB)")).toBe(2_600_000);
    expect(dockerSize("N/A")).toBe(0);
    expect(dockerSize(undefined)).toBe(0);
  });

  it("splits labels only before another key", () => {
    expect(parseLabels("com.docker.compose.project=shop,com.docker.compose.project.config_files=/a/compose.yml,/a/override.yml,x=")).toEqual({
      "com.docker.compose.project": "shop",
      "com.docker.compose.project.config_files": "/a/compose.yml,/a/override.yml",
      x: "",
    });
    expect(parseLabels("")).toEqual({});
    expect(parseLabels(null)).toEqual({});
  });

  it("reads its times", () => {
    expect(dockerTime("2026-11-07 16:00:46 -0800 PST")).toBe("2026-11-08T00:00:46.000Z");
    expect(dockerTime("2025-04-17 21:07:43.688407753 +0000 UTC")).toBe("2025-04-17T21:07:43.000Z");
    expect(dockerTime("yesterday")).toBeNull();
    expect(dockerTime(7)).toBeNull();
  });
});

describe("parseLeftovers", () => {
  const found = () => parseLeftovers(VERBOSE, SUMMARY, snap.containers);

  it("lists stopped containers with their writable layer, never running ones", () => {
    expect(found().containers).toEqual([
      { id: "c".repeat(64), name: "app-1", image: "app:latest", state: "exited", bytes: 2_600_000, project: "shop", stack: "shop", finishedAt: "2026-10-01T00:00:00.000Z" },
    ]);
  });

  it("lists images no container uses, one per id with every tag, biggest first", () => {
    expect(found().images).toEqual([
      { id: IMG_B, tags: [], bytes: 1_200_000_000, createdAt: "2026-01-02T03:04:05.000Z" },
      { id: IMG_A, tags: ["node:22", "node:lts"], bytes: 348_600_000, createdAt: "2026-11-08T00:00:46.000Z" },
    ]);
  });

  it("lists volumes no container uses, saying which hold a stack's data", () => {
    expect(found().volumes).toEqual([
      { name: ANON, bytes: 601_900_000, stack: null, volume: null, project: null, anonymous: true },
      { name: "shop_db-data", bytes: 478_000_000, stack: "shop", volume: "db-data", project: "shop", anonymous: false },
      { name: "hand-made", bytes: 1_000, stack: null, volume: null, project: null, anonymous: false },
    ]);
  });

  it("takes the build cache total from the summary, when any cache is unused", () => {
    expect(found().buildCache).toEqual({ bytes: 19_720_000_000, entries: 2 });
    const allInUse = JSON.stringify({ ...JSON.parse(VERBOSE), BuildCache: [{ InUse: "true" }] });
    expect(parseLeftovers(allInUse, SUMMARY, []).buildCache).toEqual({ bytes: 0, entries: 0 });
  });

  it("copes with sections Docker leaves out", () => {
    expect(parseLeftovers("{}", "", [])).toEqual({ containers: [], images: [], volumes: [], buildCache: { bytes: 0, entries: 0 } });
  });
});

describe("dockerLeftovers", () => {
  it("reads both reports", async () => {
    const d = await dockerLeftovers();
    expect(d.docker.state).toBe("running");
    expect(d.images).toHaveLength(2);
    expect(exec.mock.calls.every(([cmd]) => cmd === "docker")).toBe(true);
  });

  it("is empty, with the daemon's state, when Docker isn't running", async () => {
    snap.daemon = { state: "stopped", message: "Cannot connect", app: "Docker" };
    expect(await dockerLeftovers()).toMatchObject({ docker: { state: "stopped" }, images: [], volumes: [], containers: [] });
    expect(exec).not.toHaveBeenCalled();
  });

  it("says when the disk report fails", async () => {
    answer((args) => (args.includes("-v") ? { error: Object.assign(new Error("boom"), { stderr: "Error response from daemon: busy" }) } : undefined));
    const d = await dockerLeftovers();
    expect(d.images).toEqual([]);
    expect(d.error).toMatch(/busy|boom/);
  });
});

describe("dockerRemoval", () => {
  it("takes lists of names and a build cache flag", () => {
    expect(dockerRemoval({ containers: ["a"], volumes: ["v"], buildCache: true })).toEqual({ containers: ["a"], images: [], volumes: ["v"], buildCache: true });
    expect(dockerRemoval({})).toEqual({ containers: [], images: [], volumes: [], buildCache: false });
  });

  it.each([{ containers: "a" }, { images: [1] }, { volumes: [""] }, { volumes: ["x".repeat(301)] }, { buildCache: "yes" }])("refuses %j", (body) => {
    expect(dockerRemoval(body)).toBeNull();
  });
});

describe("removeDockerLeftovers", () => {
  it("removes each item with Docker's own commands, containers first, never forced", async () => {
    const r = await removeDockerLeftovers({ containers: ["c".repeat(64)], images: [IMG_A, IMG_B], volumes: ["shop_db-data"], buildCache: true });
    expect(r).toEqual({ removed: 5, failed: [] });
    expect(removals()).toEqual([
      `rm ${"c".repeat(64)}`,
      "rmi node:22",
      "rmi node:lts",
      `rmi ${IMG_B}`,
      "volume rm shop_db-data",
      "builder prune --all --force",
    ]);
    expect(removals().some((a) => / -f\b/.test(a))).toBe(false);
    expect(snap.invalidated).toBe(2);
  });

  it("leaves alone what isn't a leftover any more, or never was", async () => {
    const r = await removeDockerLeftovers({ containers: ["r".repeat(64)], images: [IMG_USED], volumes: ["in-use"], buildCache: false });
    expect(r.removed).toBe(0);
    expect(r.failed.map((f) => f.item)).toEqual(["rrrrrrrrrrrr", "uuuuuuuuuuuu", "in-use"]);
    expect(removals()).toEqual([]);
  });

  it("reports what Docker refuses and carries on", async () => {
    answer((args) => (args[0] === "volume" ? { error: Object.assign(new Error("Command failed"), { stderr: "Error response from daemon: volume is in use" }) } : undefined));
    const r = await removeDockerLeftovers({ containers: [], images: [IMG_B], volumes: ["shop_db-data"], buildCache: false });
    expect(r.removed).toBe(1);
    expect(r.failed).toEqual([{ item: "shop_db-data", error: expect.stringMatching(/in use|failed/) }]);
  });

  it("refuses when Docker isn't running, or can't report", async () => {
    snap.daemon = { state: "stopped", message: "Docker isn't running", app: "Docker" };
    await expect(removeDockerLeftovers({ containers: [], images: [], volumes: [], buildCache: true })).rejects.toThrow("Docker isn't running");
    snap.daemon = { state: "stopped", message: null, app: null };
    await expect(removeDockerLeftovers({ containers: [], images: [], volumes: [], buildCache: true })).rejects.toThrow("Docker isn't running");
    snap.daemon = { state: "running", message: null, app: "Docker" };
    answer((args) => (args.includes("-v") ? { error: new Error("boom") } : undefined));
    await expect(removeDockerLeftovers({ containers: [], images: [], volumes: [], buildCache: true })).rejects.toThrow();
    expect(removals()).toEqual([]);
  });
});
