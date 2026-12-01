"use client";

import { Bar, BarChart, Cell, LabelList, PolarAngleAxis, RadialBar, RadialBarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatBytes } from "@/lib/format";

/*
 * The Cleanup page's charts (Recharts), kept quiet: one hue (--chart-1) on
 * gray tracks, with the numbers printed beside them, so nothing has to be
 * read off a color or an arc. Clicking a part focuses it or opens it.
 */

export type PartKey = "cache" | "images" | "volumes" | "containers" | "deps" | "builds";

export interface Part {
  key: PartKey;
  label: string;
  bytes: number;
}

/** The kinds of reclaimable space. */
export const PARTS: { key: PartKey; label: string }[] = [
  { key: "cache", label: "Build cache" },
  { key: "images", label: "Unused images" },
  { key: "volumes", label: "Unused volumes" },
  { key: "containers", label: "Stopped containers" },
  { key: "deps", label: "Dependencies" },
  { key: "builds", label: "Builds and caches" },
];

const INK = "var(--chart-1)";
const share = (n: number, total: number) => (total > 0 ? `${Math.round((n / total) * 100)}%` : "0%");

/**
 * Reclaimable space as rings, biggest outside, each arc its share of the
 * whole on one angular scale, beside a list of the same kinds in the same
 * order with their size, share and a bar (rings further out look longer, so
 * the list is what to read). Clicking a ring or a row focuses that kind: the
 * other rings dim, the middle shows its share, and its row offers Review.
 */
export function SpaceRadial({ parts, focus, onFocus, onReview }: { parts: Part[]; focus: PartKey | null; onFocus: (key: PartKey | null) => void; onReview: (key: PartKey) => void }) {
  const shown = parts.filter((p) => p.bytes > 0).sort((a, b) => b.bytes - a.bytes);
  const total = shown.reduce((n, p) => n + p.bytes, 0);
  const max = shown[0]?.bytes ?? 0;
  // Recharts draws the first row innermost, so the biggest goes last.
  const data = [...shown].reverse();
  const focused = shown.find((p) => p.key === focus) ?? null;
  return (
    <div className="grid items-center gap-x-8 gap-y-4 sm:grid-cols-[200px_minmax(0,1fr)]">
      <div aria-hidden className="relative mx-auto size-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          <RadialBarChart data={data} innerRadius="36%" outerRadius="100%" barCategoryGap={3} startAngle={90} endAngle={-270} accessibilityLayer={false}>
            <PolarAngleAxis type="number" domain={[0, total]} tick={false} axisLine={false} />
            <RadialBar
              dataKey="bytes"
              background={{ fill: "var(--line)" }}
              cornerRadius={5}
              isAnimationActive={false}
              cursor="pointer"
              onClick={(entry: { payload?: { key?: PartKey } }) => {
                const key = entry?.payload?.key;
                if (key) onFocus(key === focus ? null : key);
              }}
            >
              {data.map((p) => (
                <Cell key={p.key} fill={INK} fillOpacity={focus && focus !== p.key ? 0.2 : 1} />
              ))}
            </RadialBar>
          </RadialBarChart>
        </ResponsiveContainer>
        {focused && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <span>
              <span className="block text-[20px] leading-none font-medium text-fg">{share(focused.bytes, total)}</span>
              <span className="mt-1 block max-w-20 text-[11px] leading-tight text-fg-3">{focused.label.toLowerCase()}</span>
            </span>
          </div>
        )}
      </div>
      <ul aria-label="Reclaimable space by kind, largest first (the rings from the outside in)" className="min-w-0 divide-y divide-line border-y border-line">
        {shown.map((p) => {
          const on = focus === p.key;
          return (
            <li key={p.key} className={`flex items-center transition-opacity ${on ? "bg-hover" : ""} ${focus && !on ? "opacity-60" : ""}`}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onFocus(on ? null : p.key)}
                className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto_2.75rem] items-center gap-x-3 px-2 py-2 text-left text-[13px] focus-visible:-outline-offset-2 focus-visible:outline-brand"
              >
                <span className="min-w-0">
                  <span className={`block truncate ${on ? "font-medium text-fg" : "text-fg-2"}`}>{p.label}</span>
                  <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-line">
                    <span className="block h-full rounded-full" style={{ width: `${Math.max(2, (p.bytes / Math.max(max, 1)) * 100)}%`, background: INK }} />
                  </span>
                </span>
                <span className="text-fg tabular-nums">{formatBytes(p.bytes)}</span>
                <span className="text-right text-fg-3 tabular-nums">{share(p.bytes, total)}</span>
              </button>
              {on && (
                <button type="button" onClick={() => onReview(p.key)} className="mr-2 shrink-0 rounded px-2 py-1 text-[13px] text-brand-text hover:underline focus-visible:outline-2 focus-visible:outline-brand">
                  Review
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export interface ProjectRow {
  project: string;
  total: number;
  parts: Partial<Record<PartKey, number>>;
}

/** A bar with only its data end (the right) rounded. */
function endRounded(x: number, y: number, w: number, h: number, r = 4) {
  const rr = Math.min(r, w, h / 2);
  return `M${x},${y} H${x + w - rr} A${rr},${rr} 0 0 1 ${x + w},${y + rr} V${y + h - rr} A${rr},${rr} 0 0 1 ${x + w - rr},${y + h} H${x} Z`;
}

type TipProps = { active?: boolean; payload?: ReadonlyArray<{ payload?: unknown }> };

/**
 * The projects holding the most, ranked, one bar each with its total at the
 * tip; hovering one lists what it's made of. Clicking a bar (or its line in
 * the list keyboards and screen readers use) opens that project's folders.
 */
export function ProjectBars({ rows, onPick }: { rows: ProjectRow[]; onPick: (project: string) => void }) {
  const name = (s: string) => (s.length > 22 ? `${s.slice(0, 21)}…` : s);
  return (
    <>
      <div aria-hidden>
        <ResponsiveContainer width="100%" height={rows.length * 32 + 8}>
          <BarChart layout="vertical" data={rows} margin={{ top: 4, right: 72, bottom: 4, left: 0 }} barCategoryGap={10} accessibilityLayer={false}>
            <XAxis type="number" hide />
            <YAxis
              type="category"
              dataKey="project"
              width={150}
              axisLine={false}
              tickLine={false}
              tick={(t: { x?: number | string; y?: number | string; payload?: { value?: string } }) => (
                <text x={Number(t.x) - 8} y={Number(t.y)} textAnchor="end" dominantBaseline="central" fill="var(--fg-2)" fontSize={12.5}>
                  {name(String(t.payload?.value ?? ""))}
                </text>
              )}
            />
            <Tooltip
              cursor={{ fill: "var(--hover)" }}
              isAnimationActive={false}
              content={({ active, payload }: TipProps) => {
                const row = active ? (payload?.[0]?.payload as ProjectRow | undefined) : undefined;
                if (!row) return null;
                return (
                  <div className="min-w-44 rounded-md border border-line bg-surface px-3 py-2 text-[12.5px] shadow-pop">
                    <p className="mb-1 flex justify-between gap-4 font-medium text-fg">
                      {row.project} <span className="tabular-nums">{formatBytes(row.total)}</span>
                    </p>
                    {PARTS.filter((p) => (row.parts[p.key] ?? 0) > 0).map((p) => (
                      <p key={p.key} className="flex justify-between gap-4 text-fg-2">
                        {p.label} <span className="text-fg tabular-nums">{formatBytes(row.parts[p.key]!)}</span>
                      </p>
                    ))}
                  </div>
                );
              }}
            />
            <Bar
              dataKey="total"
              fill={INK}
              barSize={14}
              isAnimationActive={false}
              cursor="pointer"
              onClick={(entry: { payload?: { project?: string }; project?: string }) => {
                const project = entry?.payload?.project ?? entry?.project;
                if (project) onPick(project);
              }}
              shape={(s: { x?: number; y?: number; width?: number; height?: number; fill?: string }) => <path d={endRounded(s.x ?? 0, s.y ?? 0, s.width ?? 0, s.height ?? 0)} fill={s.fill} />}
            >
              <LabelList
                dataKey="total"
                content={(l: { x?: number | string; y?: number | string; width?: number | string; height?: number | string; value?: unknown }) => (
                  <text x={Number(l.x) + Number(l.width) + 8} y={Number(l.y) + Number(l.height) / 2} dominantBaseline="central" fill="var(--fg-2)" fontSize={12.5}>
                    {formatBytes(Number(l.value))}
                  </text>
                )}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className="sr-only">
        {rows.map((r) => (
          <li key={r.project}>
            <button type="button" onClick={() => onPick(r.project)}>
              {r.project}: {formatBytes(r.total)}. Review its folders.
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
