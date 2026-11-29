import type { ListeningPort, PortOwner } from "./types";

/**
 * The Ports page's tree: every listening port under what holds it, under one
 * of three groups. Everything a project runs (its dev server, its scripts, its
 * containers, a server started in a terminal in its folder) sits under that
 * project; containers that belong to no project and every other process
 * (merged by name, so four "Code Helper" ports are one branch) under theirs.
 */

export type TreeGroupId = "projects" | "containers" | "apps";

export const TREE_GROUPS: { id: TreeGroupId; label: string }[] = [
  { id: "projects", label: "Projects" },
  { id: "containers", label: "Other containers" },
  { id: "apps", label: "Other apps" },
];

export interface TreeLeaf {
  id: string;
  port: ListeningPort;
  /** Reachable from other machines (all interfaces or a non-loopback address). */
  network: boolean;
  /** Held by a container whose health check passes. */
  healthy: boolean;
  /** What in the holder has it, when the holder's name doesn't say: a container's service, a script, a process. */
  detail: string | null;
}

export interface TreeHolder {
  id: string;
  label: string;
  /** The project, when the holder is one (it opens on click). */
  project: string | null;
  leaves: TreeLeaf[];
  /** How many of its ports are reachable from the network. */
  network: number;
  /** How many of its ports a healthy container holds. */
  healthy: number;
}

export interface TreeGroup {
  id: TreeGroupId;
  label: string;
  holders: TreeHolder[];
  ports: number;
  network: number;
  healthy: number;
}

const projectOf = (o: PortOwner): string | null => (o.kind === "self" ? null : o.project);

function placeOf(p: ListeningPort): { group: TreeGroupId; holder: string; project: string | null; detail: string | null } {
  const o = p.owner;
  const project = projectOf(o);
  if (project) {
    const detail =
      o.kind === "container" ? (o.service ?? o.container) : o.kind === "run" ? (o.task === "script" ? (o.script ?? "script") : o.task) : p.process;
    return { group: "projects", holder: project, project, detail };
  }
  if (o.kind === "container") return { group: "containers", holder: o.container, project: null, detail: o.image };
  if (o.kind === "self") return { group: "apps", holder: "Workbench", project: null, detail: null };
  return { group: "apps", holder: p.process ?? "Unknown process", project: null, detail: null };
}

/** The tree for these ports: groups in a fixed order (empty ones left out), holders by name, ports by number. */
export function portsTree(ports: ListeningPort[]): TreeGroup[] {
  const groups = new Map<TreeGroupId, Map<string, TreeHolder>>();
  for (const p of ports) {
    const place = placeOf(p);
    if (!groups.has(place.group)) groups.set(place.group, new Map());
    const holders = groups.get(place.group)!;
    const key = place.holder;
    if (!holders.has(key)) holders.set(key, { id: `${place.group}/${key}`, label: key, project: place.project, leaves: [], network: 0, healthy: 0 });
    const holder = holders.get(key)!;
    const network = p.scope === "network";
    const healthy = p.owner.kind === "container" && p.owner.health === "healthy";
    holder.leaves.push({ id: `${holder.id}/${p.port}/${p.pid ?? ""}`, port: p, network, healthy, detail: place.detail });
    if (network) holder.network++;
    if (healthy) holder.healthy++;
  }
  return TREE_GROUPS.filter((g) => groups.has(g.id)).map((g) => {
    const holders = [...groups.get(g.id)!.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
    for (const h of holders) h.leaves.sort((a, b) => a.port.port - b.port.port);
    return {
      id: g.id,
      label: g.label,
      holders,
      ports: holders.reduce((n, h) => n + h.leaves.length, 0),
      network: holders.reduce((n, h) => n + h.network, 0),
      healthy: holders.reduce((n, h) => n + h.healthy, 0),
    };
  });
}

export interface TreeLayout {
  /** Vertical centre of each node (root, groups, holders, leaves), by id. */
  y: Map<string, number>;
  height: number;
}

export const ROOT_ID = "root";

/**
 * Where each node sits, top to bottom: one row per port, a little more space
 * between groups, and every parent centred on the ports under it.
 */
export function layoutTree(groups: TreeGroup[], { row = 30, groupGap = 14, pad = 8 } = {}): TreeLayout {
  const y = new Map<string, number>();
  let top = pad;
  groups.forEach((g, gi) => {
    if (gi > 0) top += groupGap;
    const groupStart = top;
    for (const h of g.holders) {
      const holderStart = top;
      for (const leaf of h.leaves) {
        y.set(leaf.id, top + row / 2);
        top += row;
      }
      y.set(h.id, (holderStart + top) / 2);
    }
    y.set(g.id, (groupStart + top) / 2);
  });
  const height = top + pad;
  if (groups.length) y.set(ROOT_ID, (y.get(groups[0].id)! + y.get(groups[groups.length - 1].id)!) / 2);
  return { y, height };
}
