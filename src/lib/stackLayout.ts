/**
 * Where to draw a compose stack's services on the Running page's map, and the
 * depends_on arrows between them. Pure: same services in, same picture out.
 *
 * A service nobody depends on goes in the first column; each dependency goes
 * one column right of the rightmost service that needs it, so arrows always
 * point right. Within a column, services keep the compose file's order.
 */

export const NODE_W = 248;
export const NODE_H = 64;
export const COL_GAP = 80;
export const ROW_GAP = 12;
export const PAD = 12;
/** Length of an arrowhead, drawn just before the node it points at. */
export const ARROW = 6;

export interface LayoutNode {
  name: string;
  col: number;
  row: number;
  x: number;
  y: number;
}

export interface LayoutEdge {
  /** The service that depends... */
  from: string;
  /** ...on this one. */
  to: string;
  /** SVG path for the connector, ending at the arrowhead. */
  path: string;
  /** SVG path for the arrowhead. */
  head: string;
}

export interface StackLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
}

export function layoutStack(services: { name: string; dependsOn: string[] }[]): StackLayout {
  const names = services.map((s) => s.name);
  const known = new Set(names);
  // Who depends on each service, keeping only services in this stack.
  const dependents = new Map<string, string[]>(names.map((n) => [n, []]));
  for (const s of services) {
    for (const d of s.dependsOn) if (known.has(d) && d !== s.name) dependents.get(d)!.push(s.name);
  }

  // Column = the longest chain of dependents above it. A cycle stops where it
  // started, so every service still gets a column.
  const col = new Map<string, number>();
  const visit = (name: string, path: Set<string>): number => {
    const memo = col.get(name);
    if (memo !== undefined) return memo;
    path.add(name);
    let c = 0;
    for (const d of dependents.get(name)!) if (!path.has(d)) c = Math.max(c, visit(d, path) + 1);
    path.delete(name);
    col.set(name, c);
    return c;
  };
  for (const n of names) visit(n, new Set());

  const rowsUsed: number[] = [];
  const nodes: LayoutNode[] = names.map((name) => {
    const c = col.get(name)!;
    const row = rowsUsed[c] ?? 0;
    rowsUsed[c] = row + 1;
    return { name, col: c, row, x: PAD + c * (NODE_W + COL_GAP), y: PAD + row * (NODE_H + ROW_GAP) };
  });
  const at = new Map(nodes.map((n) => [n.name, n]));

  const edges: LayoutEdge[] = [];
  for (const s of services) {
    const from = at.get(s.name)!;
    for (const dep of s.dependsOn) {
      const to = at.get(dep);
      // Only rightward arrows; a cycle's back edge isn't drawn.
      if (!to || to.col <= from.col) continue;
      const x1 = from.x + NODE_W;
      const y1 = from.y + NODE_H / 2;
      const x2 = to.x - ARROW;
      const y2 = to.y + NODE_H / 2;
      const mid = (x1 + x2) / 2;
      edges.push({
        from: s.name,
        to: dep,
        path: y1 === y2 ? `M${x1} ${y1}H${x2}` : `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`,
        head: `M${x2} ${y2 - 3.5}L${x2 + ARROW} ${y2}L${x2} ${y2 + 3.5}Z`,
      });
    }
  }

  const cols = names.length ? Math.max(...nodes.map((n) => n.col)) + 1 : 0;
  const rows = rowsUsed.length ? Math.max(...rowsUsed) : 0;
  return {
    nodes,
    edges,
    width: cols ? PAD * 2 + cols * NODE_W + (cols - 1) * COL_GAP : 0,
    height: rows ? PAD * 2 + rows * NODE_H + (rows - 1) * ROW_GAP : 0,
  };
}
