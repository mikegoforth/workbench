"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CircleCheck, ExternalLink, Globe, Hash, Link } from "lucide-react";
import { ageShort } from "@/lib/format";
import { layoutTree, portsTree, ROOT_ID, type TreeGroup, type TreeHolder, type TreeLeaf } from "@/lib/portsTree";
import type { ListeningPort } from "@/lib/types";
import { copyText, openContextMenu } from "./contextMenu";

const PILL = 24;
const PAD = 4;
const MIN_GAP = 40;
const MAX_GAP = 96;
// Column widths: the count at the root, the groups, the holders; ports take what's left (within limits).
const W = { root: 76, group: 150, holder: 184 };
const LEAF_MIN = 190;
const LEAF_MAX = 230;

/**
 * A branch's color: amber when a port under it is reachable from your network
 * (exposure wins), green when every port under it is held by a healthy
 * container, gray otherwise. Both colors are checked against each other for
 * color-blind readers, and ports carry an icon too (globe, check).
 */
type Tone = "network" | "healthy" | "plain";
const toneOf = (network: number, healthy: number, ports: number): Tone => (network > 0 ? "network" : ports > 0 && healthy === ports ? "healthy" : "plain");
const STROKE: Record<Tone, string> = { network: "var(--exposed)", healthy: "var(--healthy)", plain: "var(--line-strong)" };

type Node = { id: string; parent: string | null; tone: Tone; children: string[] };

/** Every node by id, with its parent and children, for highlighting a branch. */
function index(groups: TreeGroup[]): Map<string, Node> {
  const nodes = new Map<string, Node>();
  const sum = (k: "network" | "healthy" | "ports") => groups.reduce((n, g) => n + g[k], 0);
  nodes.set(ROOT_ID, { id: ROOT_ID, parent: null, tone: toneOf(sum("network"), sum("healthy"), sum("ports")), children: groups.map((g) => g.id) });
  for (const g of groups) {
    nodes.set(g.id, { id: g.id, parent: ROOT_ID, tone: toneOf(g.network, g.healthy, g.ports), children: g.holders.map((h) => h.id) });
    for (const h of g.holders) {
      nodes.set(h.id, { id: h.id, parent: g.id, tone: toneOf(h.network, h.healthy, h.leaves.length), children: h.leaves.map((l) => l.id) });
      for (const l of h.leaves) nodes.set(l.id, { id: l.id, parent: h.id, tone: toneOf(Number(l.network), Number(l.healthy), 1), children: [] });
    }
  }
  return nodes;
}

/** A node, its ancestors and everything under it: what lights up when it's hovered or focused. */
function branch(nodes: Map<string, Node>, id: string): Set<string> {
  const out = new Set<string>();
  for (let n: Node | undefined = nodes.get(id); n; n = n.parent ? nodes.get(n.parent) : undefined) out.add(n.id);
  const down = (n: Node) => n.children.forEach((c) => (out.add(c), down(nodes.get(c)!)));
  const start = nodes.get(id);
  if (start) down(start);
  return out;
}

function reach(p: ListeningPort): string {
  const where = p.addresses.join(", ");
  if (p.scope === "network") return `Reachable from your network${where ? ` (${where})` : ""}`;
  if (p.scope === "loopback") return `This computer only${where ? ` (${where})` : ""}`;
  return where || "Address unknown";
}

/**
 * The Ports page's tree view (a dendrogram): every listening port under what
 * holds it, under Projects, Other containers or Other apps. Branches that lead
 * to a port reachable from your network are amber, so exposure traces back to
 * its owner at a glance; the rest are a quiet gray. Hover or focus a port for
 * its details (each port is a button with them in its label, for screen
 * readers); a project opens on click.
 */
export default function PortsTree({ ports, onOpenProject }: { ports: ListeningPort[]; onOpenProject: (project: string) => void }) {
  const groups = useMemo(() => portsTree(ports), [ports]);
  const nodes = useMemo(() => index(groups), [groups]);
  const { y, height } = useMemo(() => layoutTree(groups, { row: 30, groupGap: 14, pad: 10 }), [groups]);
  const [hot, setHot] = useState<string | null>(null);
  const lit = useMemo(() => (hot ? branch(nodes, hot) : null), [hot, nodes]);

  // Columns spread out with the card's width; narrower than the minimum, it scrolls sideways.
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fixed = PAD * 2 + W.root + W.group + W.holder;
  const gap = Math.min(MAX_GAP, Math.max(MIN_GAP, (width - fixed - LEAF_MIN) / 3));
  const leafW = Math.min(LEAF_MAX, Math.max(LEAF_MIN, width - fixed - gap * 3));
  const x = { root: PAD, group: PAD + W.root + gap, holder: PAD + W.root + W.group + gap * 2, leaf: PAD + W.root + W.group + W.holder + gap * 3 };
  const total = x.leaf + leafW + PAD;

  const leaves = groups.flatMap((g) => g.holders.flatMap((h) => h.leaves.map((l) => ({ leaf: l, holder: h }))));
  const total_ports = leaves.length;
  const exposed = leaves.filter((l) => l.leaf.network).length;
  const healthy = leaves.filter((l) => l.leaf.healthy && !l.leaf.network).length;

  // Links: each child to its parent, from the parent's right edge to the child's left.
  const links: { id: string; d: string; tone: Tone }[] = [];
  const link = (child: string, x1: number, parent: string, x2: number) => {
    const y1 = y.get(parent)!;
    const y2 = y.get(child)!;
    const mid = (x1 + x2) / 2;
    links.push({ id: child, d: `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`, tone: nodes.get(child)!.tone });
  };
  for (const g of groups) {
    link(g.id, x.root + W.root, ROOT_ID, x.group);
    for (const h of g.holders) {
      link(h.id, x.group + W.group, g.id, x.holder);
      for (const l of h.leaves) link(l.id, x.holder + W.holder, h.id, x.leaf);
    }
  }

  const dim = (id: string) => (lit && !lit.has(id) ? "opacity-35" : "");
  const at = (id: string) => ({ top: y.get(id)! - PILL / 2 });
  const hotLeaf = hot ? leaves.find((l) => l.leaf.id === hot) : undefined;

  return (
    <div>
      {/* The two branch colors, as line keys like the marks they name. */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pb-2 text-[12.5px] text-fg-2">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-5 rounded-full" style={{ background: "var(--exposed)" }} />
          <Globe aria-hidden size={13} className="text-warn" />
          Reachable from your network{exposed > 0 && <span className="text-fg-3 tabular-nums">· {exposed}</span>}
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-5 rounded-full" style={{ background: "var(--healthy)" }} />
          <CircleCheck aria-hidden size={13} style={{ color: "var(--healthy)" }} />
          Healthy container{healthy > 0 && <span className="text-fg-3 tabular-nums">· {healthy}</span>}
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-5 rounded-full" style={{ background: "var(--line-strong)" }} />
          This computer only
        </span>
        <span className="ml-auto hidden text-fg-3 md:inline">Hover a port for details; click a project to open it.</span>
      </div>

      <div ref={box} className="overflow-x-auto">
        <div role="group" aria-label={`${total_ports} listening ports, by what holds them`} className="relative" style={{ width: Math.max(total, width), height }} onMouseLeave={() => setHot(null)}>
          <svg aria-hidden className="absolute inset-0" width={Math.max(total, width)} height={height}>
            {links.map((l) => (
              <path
                key={l.id}
                d={l.d}
                fill="none"
                strokeLinecap="round"
                className={`transition-opacity ${dim(l.id)}`}
                style={{ stroke: STROKE[l.tone], strokeWidth: lit?.has(l.id) ? 2.25 : 1.5 }}
              />
            ))}
          </svg>

          <Pill x={x.root} w={W.root} style={at(ROOT_ID)} className={dim(ROOT_ID)} onHover={() => setHot(ROOT_ID)}>
            <span className="font-medium text-fg tabular-nums">{total_ports}</span>
            <span className="text-fg-3">{total_ports === 1 ? "port" : "ports"}</span>
          </Pill>

          {groups.map((g) => (
            <GroupNodes key={g.id} group={g} x={x} at={at} dim={dim} setHot={setHot} onOpenProject={onOpenProject} leafW={leafW} />
          ))}

          {hotLeaf && <Tip leaf={hotLeaf.leaf} holder={hotLeaf.holder} left={x.leaf} top={y.get(hotLeaf.leaf.id)! + PILL / 2 + 6} height={height} width={leafW} />}
        </div>
      </div>
    </div>
  );
}

function GroupNodes({
  group: g,
  x,
  at,
  dim,
  setHot,
  onOpenProject,
  leafW,
}: {
  group: TreeGroup;
  x: { root: number; group: number; holder: number; leaf: number };
  at: (id: string) => { top: number };
  dim: (id: string) => string;
  setHot: (id: string | null) => void;
  onOpenProject: (project: string) => void;
  leafW: number;
}) {
  return (
    <>
      <Pill x={x.group} w={W.group} style={at(g.id)} className={dim(g.id)} onHover={() => setHot(g.id)}>
        <span className="truncate font-medium text-fg">{g.label}</span>
        <span className="text-fg-3 tabular-nums">{g.ports}</span>
      </Pill>
      {g.holders.map((h) => (
        <HolderNodes key={h.id} holder={h} x={x} at={at} dim={dim} setHot={setHot} onOpenProject={onOpenProject} leafW={leafW} />
      ))}
    </>
  );
}

function HolderNodes({
  holder: h,
  x,
  at,
  dim,
  setHot,
  onOpenProject,
  leafW,
}: {
  holder: TreeHolder;
  x: { holder: number; leaf: number };
  at: (id: string) => { top: number };
  dim: (id: string) => string;
  setHot: (id: string | null) => void;
  onOpenProject: (project: string) => void;
  leafW: number;
}) {
  const label = (
    <>
      <span className={`truncate ${h.project ? "text-brand-text" : "text-fg"}`}>{h.label}</span>
      {h.leaves.length > 1 && <span className="text-fg-3 tabular-nums">{h.leaves.length}</span>}
    </>
  );
  return (
    <>
      {h.project ? (
        <Pill
          as="button"
          x={x.holder}
          w={W.holder}
          style={at(h.id)}
          className={`hover:bg-hover ${dim(h.id)}`}
          onHover={() => setHot(h.id)}
          onClick={() => onOpenProject(h.project!)}
          title={`Open ${h.project}`}
        >
          {/* A project's mark, beside its name: the brand color, which only projects wear here. */}
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-brand" />
          {label}
        </Pill>
      ) : (
        <Pill x={x.holder} w={W.holder} style={at(h.id)} className={dim(h.id)} onHover={() => setHot(h.id)} title={h.label}>
          {label}
        </Pill>
      )}
      {h.leaves.map((l) => (
        <LeafNode key={l.id} leaf={l} holder={h} x={x.leaf} w={leafW} style={at(l.id)} className={dim(l.id)} setHot={setHot} onOpenProject={onOpenProject} />
      ))}
    </>
  );
}

function LeafNode({
  leaf: l,
  holder,
  x,
  w,
  style,
  className,
  setHot,
  onOpenProject,
}: {
  leaf: TreeLeaf;
  holder: TreeHolder;
  onOpenProject: (project: string) => void;
  x: number;
  w: number;
  style: { top: number };
  className: string;
  setHot: (id: string | null) => void;
}) {
  const p = l.port;
  return (
    <Pill
      as="button"
      x={x}
      w={w}
      style={style}
      className={`${l.network ? "border-[var(--exposed)]!" : l.healthy ? "border-[var(--healthy)]!" : ""} focus-visible:ring-2 focus-visible:ring-brand ${className}`}
      onHover={() => setHot(l.id)}
      onFocus={() => setHot(l.id)}
      onBlur={() => setHot(null)}
      onContextMenu={(e) =>
        openContextMenu(e, `Port ${p.port}`, [
          p.url ? { label: "Open in Browser", icon: ExternalLink, href: p.url } : null,
          { label: "Copy Address", icon: Link, onSelect: () => copyText(p.url ?? `localhost:${p.port}`) },
          { label: "Copy Port", icon: Hash, onSelect: () => copyText(String(p.port)) },
          null,
          holder.project ? { label: `Open ${holder.project}`, icon: ArrowRight, onSelect: () => onOpenProject(holder.project!) } : null,
        ])
      }
      aria-label={`Port ${p.port}, ${holder.label}${l.detail ? ` (${l.detail})` : ""}${l.healthy ? ", healthy container" : ""}. ${reach(p)}.`}
    >
      {l.network ? (
        <Globe aria-hidden size={13} className="shrink-0 text-warn" />
      ) : (
        l.healthy && <CircleCheck aria-hidden size={13} className="shrink-0" style={{ color: "var(--healthy)" }} />
      )}
      <span className="font-mono text-[12.5px] text-fg tabular-nums">:{p.port}</span>
      {l.detail && <span className="truncate text-fg-3">{l.detail}</span>}
    </Pill>
  );
}

/** A node: a small labelled chip on the tree, positioned by its column and row. */
function Pill({
  as = "div",
  x,
  w,
  style,
  className = "",
  onHover,
  children,
  ...rest
}: {
  as?: "div" | "button";
  x: number;
  w: number;
  style: { top: number };
  className?: string;
  onHover: () => void;
  children: React.ReactNode;
  onClick?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  title?: string;
  "aria-label"?: string;
}) {
  const Tag = as;
  return (
    <Tag
      {...(as === "button" ? { type: "button" as const } : {})}
      {...rest}
      onMouseEnter={onHover}
      className={`absolute flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-left text-[12.5px] leading-none whitespace-nowrap transition-opacity ${className}`}
      style={{ left: x, width: w, height: PILL, top: style.top }}
    >
      {children}
    </Tag>
  );
}

/** A port's details, under its chip (above, near the bottom). Text only: names come from processes and containers. */
function Tip({ leaf, holder, left, top, height, width }: { leaf: TreeLeaf; holder: TreeHolder; left: number; top: number; height: number; width: number }) {
  const p = leaf.port;
  const above = top + 110 > height;
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-10 rounded-md border border-line bg-surface px-3 py-2 text-[12.5px] shadow-pop"
      style={{ left, width: Math.max(width, 240), ...(above ? { bottom: height - top + PILL + 12 } : { top }) }}
    >
      <p className="font-mono text-[13px] font-medium text-fg">:{p.port}</p>
      <p className={leaf.network ? "text-warn" : "text-fg-2"}>{reach(p)}</p>
      {p.owner.kind === "container" && p.owner.health && (
        <p className="text-fg-2">
          Container {p.owner.health === "starting" ? "starting" : p.owner.health}
        </p>
      )}
      <p className="mt-1 text-fg-2">
        {holder.label}
        {leaf.detail ? ` · ${leaf.detail}` : ""}
      </p>
      {(p.process || p.pid || p.startedAt) && (
        <p className="text-fg-3">
          {/* An app's name is already the line above. */}
          {[p.process && p.process !== holder.label ? p.process : null, p.pid ? `pid ${p.pid}` : null, p.startedAt ? `up ${ageShort(p.startedAt)}` : null]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
    </div>
  );
}
