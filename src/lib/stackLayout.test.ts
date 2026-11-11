import { describe, expect, it } from "vitest";
import { ARROW, COL_GAP, NODE_H, NODE_W, PAD, ROW_GAP, layoutStack } from "./stackLayout";

const svc = (name: string, dependsOn: string[] = []) => ({ name, dependsOn });
const col = (layout: ReturnType<typeof layoutStack>, name: string) => layout.nodes.find((n) => n.name === name)!.col;

describe("layoutStack", () => {
  it("puts dependencies one column right of what needs them, with an arrow each", () => {
    const layout = layoutStack([svc("worker", ["clickhouse", "minio"]), svc("clickhouse"), svc("minio")]);
    expect(layout.nodes).toEqual([
      { name: "worker", col: 0, row: 0, x: PAD, y: PAD },
      { name: "clickhouse", col: 1, row: 0, x: PAD + NODE_W + COL_GAP, y: PAD },
      { name: "minio", col: 1, row: 1, x: PAD + NODE_W + COL_GAP, y: PAD + NODE_H + ROW_GAP },
    ]);
    expect(layout.edges.map((e) => [e.from, e.to])).toEqual([
      ["worker", "clickhouse"],
      ["worker", "minio"],
    ]);
    expect(layout.width).toBe(PAD * 2 + 2 * NODE_W + COL_GAP);
    expect(layout.height).toBe(PAD * 2 + 2 * NODE_H + ROW_GAP);
  });

  it("draws a level arrow straight and ends it at the arrowhead", () => {
    const layout = layoutStack([svc("app", ["db"]), svc("db")]);
    const x1 = PAD + NODE_W;
    const x2 = PAD + NODE_W + COL_GAP - ARROW;
    const y = PAD + NODE_H / 2;
    expect(layout.edges[0]).toEqual({ from: "app", to: "db", path: `M${x1} ${y}H${x2}`, head: `M${x2} ${y - 3.5}L${x2 + ARROW} ${y}L${x2} ${y + 3.5}Z` });
  });

  it("places a shared dependency right of its deepest dependent", () => {
    // web -> api -> db, and web -> db directly: db must sit right of api.
    const layout = layoutStack([svc("web", ["api", "db"]), svc("api", ["db"]), svc("db")]);
    expect([col(layout, "web"), col(layout, "api"), col(layout, "db")]).toEqual([0, 1, 2]);
    expect(layout.edges).toHaveLength(3);
  });

  it("keeps unrelated services in one column, in the file's order", () => {
    const layout = layoutStack([svc("postgres"), svc("redis"), svc("mailpit")]);
    expect(layout.nodes.map((n) => [n.name, n.col, n.row])).toEqual([
      ["postgres", 0, 0],
      ["redis", 0, 1],
      ["mailpit", 0, 2],
    ]);
    expect(layout.edges).toEqual([]);
  });

  it("survives a dependency cycle without a back arrow", () => {
    const layout = layoutStack([svc("a", ["b"]), svc("b", ["a"])]);
    expect(layout.nodes).toHaveLength(2);
    for (const e of layout.edges) expect(col(layout, e.to)).toBeGreaterThan(col(layout, e.from));
  });

  it("ignores depends_on that names a service outside the stack, or itself", () => {
    const layout = layoutStack([svc("app", ["elsewhere", "app"])]);
    expect(layout.nodes).toEqual([{ name: "app", col: 0, row: 0, x: PAD, y: PAD }]);
    expect(layout.edges).toEqual([]);
  });

  it("is empty for no services", () => {
    expect(layoutStack([])).toEqual({ nodes: [], edges: [], width: 0, height: 0 });
  });
});
