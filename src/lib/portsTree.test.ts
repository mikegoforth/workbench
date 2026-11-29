import { describe, expect, it } from "vitest";
import { layoutTree, portsTree, ROOT_ID } from "./portsTree";
import type { ListeningPort, PortOwner } from "./types";

const port = (n: number, owner: PortOwner, over: Partial<ListeningPort> = {}): ListeningPort => ({
  port: n,
  addresses: ["127.0.0.1"],
  scope: "loopback",
  pid: n,
  process: "node",
  startedAt: null,
  owner,
  url: null,
  ...over,
});

const ports = [
  port(5433, { kind: "container", project: "shop", container: "shop-db-1", image: "postgres:16", stack: "shop", service: "db", stackDir: "", health: "healthy" }, { scope: "network" }),
  port(3000, { kind: "run", project: "shop", slot: "dev", task: "dev", script: null }),
  port(8080, { kind: "process", project: "blog" }, { process: "python3" }),
  port(6379, { kind: "container", project: null, container: "redis", image: "redis:7", stack: null, service: null, stackDir: null, health: "healthy" }),
  port(9001, { kind: "process", project: null }, { process: "Code Helper" }),
  port(9000, { kind: "process", project: null }, { process: "Code Helper" }),
  port(7000, { kind: "process", project: null }, { process: "ControlCenter" }, ),
  port(3100, { kind: "self" }),
];

describe("portsTree", () => {
  it("puts everything a project runs under the project, the rest under other containers and apps", () => {
    const tree = portsTree(ports);
    expect(tree.map((g) => [g.label, g.ports, g.network])).toEqual([
      ["Projects", 3, 1],
      ["Other containers", 1, 0],
      ["Other apps", 4, 0],
    ]);
    const [projects, containers, apps] = tree;
    expect(projects.holders.map((h) => [h.label, h.project, h.leaves.map((l) => [l.port.port, l.detail])])).toEqual([
      ["blog", "blog", [[8080, "python3"]]],
      // Its dev server and its database, together, by port.
      ["shop", "shop", [[3000, "dev"], [5433, "db"]]],
    ]);
    expect(containers.holders.map((h) => [h.label, h.project])).toEqual([["redis", null]]);
    // Same-named apps merge into one branch.
    expect(apps.holders.map((h) => [h.label, h.leaves.map((l) => l.port.port)])).toEqual([
      ["Code Helper", [9000, 9001]],
      ["ControlCenter", [7000]],
      ["Workbench", [3100]],
    ]);
  });

  it("counts ports reachable from the network on each branch", () => {
    const shop = portsTree(ports)[0].holders.find((h) => h.label === "shop")!;
    expect(shop.network).toBe(1);
    expect(shop.leaves.find((l) => l.port.port === 5433)!.network).toBe(true);
  });

  it("counts ports a healthy container holds", () => {
    const tree = portsTree(ports);
    // redis is healthy and local; shop's db is healthy too, but open to the network.
    expect(tree.map((g) => [g.id, g.healthy])).toEqual([
      ["projects", 1],
      ["containers", 1],
      ["apps", 0],
    ]);
    const redis = tree[1].holders[0];
    expect([redis.healthy, redis.leaves[0].healthy, redis.leaves[0].network]).toEqual([1, true, false]);
  });

  it("leaves out empty groups", () => {
    expect(portsTree([ports[7]]).map((g) => g.id)).toEqual(["apps"]);
    expect(portsTree([])).toEqual([]);
  });
});

describe("layoutTree", () => {
  it("gives each port a row and centres every parent on the ports under it", () => {
    const tree = portsTree(ports);
    const { y, height } = layoutTree(tree, { row: 30, groupGap: 10, pad: 0 });
    const shop = tree[0].holders[1];
    const [a, b] = shop.leaves.map((l) => y.get(l.id)!);
    expect(b - a).toBe(30);
    expect(y.get(shop.id)).toBe((a + b) / 2);
    // 8 rows and two gaps between three groups.
    expect(height).toBe(8 * 30 + 2 * 10);
    expect(y.get(ROOT_ID)).toBe((y.get(tree[0].id)! + y.get(tree[2].id)!) / 2);
  });
});
