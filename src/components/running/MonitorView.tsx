"use client";

import { Fragment, useMemo } from "react";
import { ageShort, formatBytes } from "@/lib/format";
import { portNotes } from "@/lib/runningInsights";
import type { ContainersUsage, DevService, DevStatus, PortsResult } from "@/lib/types";
import { serviceState } from "../Docker";
import type { Ctx, Item } from "../model";
import { Card, TABLE, TD, TH } from "../ui";
import type { UsageSample } from "./data";
import { PortChip, TONE_TEXT, ToneIcon, devCommand, portUrls } from "./parts";

interface Props {
  ctx: Ctx;
  items: Item[];
  devs: Record<string, DevStatus>;
  usage: { latest: ContainersUsage | null; history: Record<string, UsageSample[]> };
  ports: PortsResult | null;
  colors: Map<string, string>;
}

/** CPU and memory of everything running: totals, a stacked CPU chart by project, memory split, and a table. */
export default function MonitorView({ ctx, items, devs, usage, ports, colors }: Props) {
  const urls = useMemo(() => portUrls(ports), [ports]);
  const projects = items.map((i) => i.project.name);
  const services = (name: string): DevService[] => (devs[name]?.stacks ?? []).flatMap((st) => st.services.filter((s) => s.container));
  const now = (s: DevService) => (s.containerId ? usage.latest?.usage[s.containerId] : undefined);

  const perProject = projects.map((name) => {
    const list = services(name);
    const cpu = list.reduce((sum, s) => sum + (now(s)?.cpu ?? 0), 0);
    const memory = list.reduce((sum, s) => sum + (now(s)?.memory ?? 0), 0);
    return { name, list, cpu, memory };
  });
  const totalCpu = perProject.reduce((s, p) => s + p.cpu, 0);
  const totalMemory = perProject.reduce((s, p) => s + p.memory, 0);
  const all = perProject.flatMap((p) => p.list);
  const failing = all.filter((s) => serviceState(s).tone === "bad").length;
  const notes = ports ? portNotes(ports.ports, new Set(projects)) : null;
  const exposed = notes?.rows.filter((r) => r.exposed).length ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        <Tile label="CPU" value={usage.latest ? `${Math.round(totalCpu)}%` : "…"} note="of one core, all containers" />
        <Tile label="Memory" value={usage.latest ? formatBytes(totalMemory) : "…"} note={`across ${all.length} containers`} />
        <Tile label="Containers" value={String(all.length)} note={failing ? `${failing} failing` : "none failing"} tone={failing ? "bad" : "ok"} />
        <Tile label="Ports" value={notes ? String(notes.rows.length) : "…"} note={exposed ? `${exposed} reachable beyond this computer` : "all on this computer"} tone={exposed ? "warn" : undefined} />
      </div>

      <div className="flex flex-wrap gap-4">
        <Card className="min-w-0 flex-[999_1_480px] rounded-2xl p-4">
          <h2 className="text-[15px] font-medium">CPU by project</h2>
          <p className="mb-3 text-[12.5px] text-fg-2">Percent of one core, last {usage.latest ? "15 minutes while this page is open" : "few minutes"}</p>
          <CpuChart projects={perProject} history={usage.history} colors={colors} />
        </Card>
        <Card className="min-w-0 flex-[1_1_300px] rounded-2xl p-4">
          <h2 className="text-[15px] font-medium">Memory by project</h2>
          <p className="mb-3 text-[12.5px] text-fg-2">{usage.latest ? `${formatBytes(totalMemory)} in containers right now` : "Measuring…"}</p>
          <MemorySplit projects={perProject} total={totalMemory} colors={colors} />
        </Card>
      </div>

      <Card className="overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className={`${TABLE} min-w-[860px]`}>
            <thead>
              <tr>
                <th scope="col" className={`${TH} pl-4`}>Name</th>
                <th scope="col" className={TH}>Status</th>
                <th scope="col" className={TH}>CPU</th>
                <th scope="col" className={TH}>Memory</th>
                <th scope="col" className={TH}>Ports</th>
                <th scope="col" className={`${TH} pr-4`}>Up</th>
              </tr>
            </thead>
            <tbody>
              {perProject.map((p) => {
                const dev = devs[p.name];
                return (
                  <Fragment key={p.name}>
                    <tr className="bg-subtle">
                      <th scope="rowgroup" colSpan={2} className={`${TD} pl-4 text-left font-medium`}>
                        <span className="inline-flex items-center gap-2">
                          <span aria-hidden className="size-2.5 rounded-full" style={{ background: colors.get(p.name) }} />
                          <button type="button" onClick={() => ctx.actions.open(p.name)} className="text-brand-text hover:underline">
                            {p.name}
                          </button>
                        </span>
                      </th>
                      <td className={`${TD} text-fg-2 tabular-nums`}>{usage.latest ? `${p.cpu.toFixed(1)}%` : "—"}</td>
                      <td className={`${TD} text-fg-2 tabular-nums`}>{usage.latest ? formatBytes(p.memory) : "—"}</td>
                      <td className={TD} colSpan={2} />
                    </tr>
                    {dev?.processRunning && (
                      <tr>
                        <td className={`${TD} pl-9`}>
                          {dev.task === "install" ? "Installing dependencies" : "Dev server"}
                          <span className="block font-mono text-[12px] text-fg-2">{devCommand(dev.steps) ?? "Start"}</span>
                        </td>
                        <td className={TD}>
                          <span className="inline-flex items-center gap-1.5 text-[13px] text-ok">
                            <ToneIcon tone="ok" size={13} />
                            Running
                          </span>
                        </td>
                        <td className={`${TD} text-fg-3`} colSpan={2} title="Workbench measures containers only">
                          Not measured
                        </td>
                        <td className={TD}>{dev.url ? <a href={dev.url} target="_blank" rel="noopener noreferrer" className="font-mono text-[12.5px] text-brand-text hover:underline">{dev.url.replace(/^https?:\/\//, "")}</a> : "—"}</td>
                        <td className={`${TD} pr-4 text-fg-2`}>{dev.startedAt ? ageShort(dev.startedAt) : "—"}</td>
                      </tr>
                    )}
                    {p.list.map((s) => {
                      const st = serviceState(s);
                      const use = now(s);
                      const hist = s.containerId ? (usage.history[s.containerId] ?? []) : [];
                      const limit = s.memoryLimit ?? use?.memoryLimit ?? null;
                      return (
                        <tr key={s.container}>
                          <td className={`${TD} pl-9`}>
                            {s.name}
                            <span className="block font-mono text-[12px] text-fg-2">{s.image}</span>
                          </td>
                          <td className={TD}>
                            <span className={`inline-flex items-center gap-1.5 text-[13px] ${TONE_TEXT[st.tone]}`}>
                              <ToneIcon tone={st.tone} size={13} />
                              {st.label}
                            </span>
                          </td>
                          <td className={TD}>
                            <span className="flex items-center gap-2.5">
                              <Sparkline values={hist.map((h) => h.cpu ?? 0)} tone={st.tone} />
                              <span className="text-[13px] tabular-nums">{use?.cpu != null ? `${use.cpu.toFixed(1)}%` : "—"}</span>
                            </span>
                          </td>
                          <td className={TD}>
                            <span className="flex items-center gap-2.5">
                              <Meter value={use?.memory ?? null} max={limit} />
                              <span className="text-[13px] tabular-nums" title={limit ? `of ${formatBytes(limit)}` : undefined}>
                                {use?.memory != null ? formatBytes(use.memory) : "—"}
                              </span>
                            </span>
                          </td>
                          <td className={TD}>
                            <span className="flex flex-wrap gap-1">
                              {s.ports.length ? s.ports.map((port) => <PortChip key={port} port={port} url={urls.get(port)} exposed={s.exposedPorts.includes(port)} />) : <span className="text-fg-3">—</span>}
                            </span>
                          </td>
                          <td className={`${TD} pr-4 text-fg-2`}>{st.up && s.startedAt ? ageShort(s.startedAt) : "—"}</td>
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function Tile({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "ok" | "warn" | "bad" }) {
  return (
    <Card className="rounded-2xl p-4">
      <h2 className="text-[13px] font-medium text-fg-2">{label}</h2>
      <p className="mt-1 text-[28px] leading-tight font-normal">{value}</p>
      <p className={`mt-1 text-[12.5px] ${tone ? TONE_TEXT[tone] : "text-fg-2"}`}>{note}</p>
    </Card>
  );
}

/** Small CPU trend: a 2px line in the status color (blue when fine). */
function Sparkline({ values, tone }: { values: number[]; tone: string }) {
  if (values.length < 2) return <span aria-hidden className="inline-block h-6 w-24 rounded bg-subtle" />;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 96},${22 - (v / max) * 20}`).join(" ");
  const color = tone === "bad" ? "var(--color-bad)" : tone === "warn" ? "var(--color-warn)" : "var(--color-brand)";
  return (
    <svg aria-hidden width={96} height={24} viewBox="0 0 96 24" className="shrink-0">
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Memory against the container's limit: a thin bar that turns amber past 75% and red past 90%. */
function Meter({ value, max }: { value: number | null; max: number | null }) {
  const pct = value != null && max ? Math.min(1, value / max) : 0;
  const fill = pct > 0.9 ? "bg-bad-dot" : pct > 0.75 ? "bg-warn-dot" : "bg-brand";
  return (
    <span aria-hidden className="block h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-subtle">
      <span className={`block h-full rounded-full ${fill}`} style={{ width: `${Math.round(pct * 100)}%` }} />
    </span>
  );
}

const W = 600;
const H = 180;
const LEFT = 36;
const BOTTOM = 160;
const TOP = 12;

function niceMax(v: number): number {
  const step = v <= 50 ? 10 : v <= 200 ? 50 : 100;
  return Math.max(10, Math.ceil(v / step) * step);
}

/** CPU stacked by project over the sampled minutes, with a legend; says so while it's still collecting. */
function CpuChart({ projects, history, colors }: { projects: { name: string; list: DevService[]; cpu: number }[]; history: Record<string, UsageSample[]>; colors: Map<string, string> }) {
  const times = [...new Set(Object.values(history).flatMap((h) => h.map((s) => s.at)))].sort((a, b) => a - b).slice(-45);
  const series = projects.map((p) => ({
    name: p.name,
    values: times.map((t) => p.list.reduce((sum, s) => sum + ((s.containerId && history[s.containerId]?.find((x) => x.at === t)?.cpu) || 0), 0)),
  }));
  const legend = (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px]">
      {projects.map((p) => (
        <li key={p.name} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-sm" style={{ background: colors.get(p.name) }} />
          <span className="text-fg">{p.name}</span>
          <span className="text-fg-2 tabular-nums">{p.cpu.toFixed(1)}%</span>
        </li>
      ))}
    </ul>
  );
  if (times.length < 2) {
    return (
      <>
        <div className="grid h-45 place-items-center rounded-xl bg-subtle text-[13px] text-fg-2">Collecting samples. The chart fills in over the next minute.</div>
        {legend}
      </>
    );
  }
  const totals = times.map((_, i) => series.reduce((s, x) => s + x.values[i], 0));
  const max = niceMax(Math.max(...totals));
  const x = (i: number) => LEFT + (i / (times.length - 1)) * (W - LEFT);
  const y = (v: number) => BOTTOM - (v / max) * (BOTTOM - TOP);
  const base = times.map(() => 0);
  const areas = series.map((s) => {
    const lower = [...base];
    const upper = base.map((b, i) => b + s.values[i]);
    upper.forEach((u, i) => (base[i] = u));
    const top = upper.map((u, i) => `${x(i)},${y(u)}`).join(" L");
    const bottom = lower.map((l, i) => `${x(i)},${y(l)}`).reverse().join(" L");
    return { name: s.name, d: `M${top} L${bottom} Z` };
  });
  return (
    <>
      <svg role="img" aria-label={`CPU by project over the last ${times.length} samples; now ${Math.round(totals[totals.length - 1])}% in total`} viewBox={`0 0 ${W} ${H + 16}`} className="block w-full">
        <path d={`M${LEFT} ${y(max / 2)}H${W}`} stroke="var(--color-line)" strokeWidth={1} />
        <path d={`M${LEFT} ${BOTTOM}H${W}`} stroke="var(--color-line-strong)" strokeWidth={1} />
        {areas.map((a) => (
          <path key={a.name} d={a.d} fill={colors.get(a.name)} fillOpacity={0.8} stroke="var(--color-surface)" strokeWidth={1.5} strokeLinejoin="round" />
        ))}
        <text x={LEFT - 6} y={TOP + 4} fontSize={11} textAnchor="end" fill="var(--color-fg-2)">{max}%</text>
        <text x={LEFT - 6} y={y(max / 2) + 4} fontSize={11} textAnchor="end" fill="var(--color-fg-2)">{max / 2}%</text>
        <text x={LEFT - 6} y={BOTTOM + 4} fontSize={11} textAnchor="end" fill="var(--color-fg-2)">0</text>
        <text x={LEFT} y={H + 10} fontSize={11} fill="var(--color-fg-2)">{ageShort(new Date(times[0]).toISOString())} ago</text>
        <text x={W} y={H + 10} fontSize={11} textAnchor="end" fill="var(--color-fg-2)">now</text>
      </svg>
      {legend}
    </>
  );
}

/** Memory as one bar split by project, each part labelled in the list under it. */
function MemorySplit({ projects, total, colors }: { projects: { name: string; memory: number }[]; total: number; colors: Map<string, string> }) {
  const parts = projects.filter((p) => p.memory > 0).sort((a, b) => b.memory - a.memory);
  if (!total) return <div className="grid h-10 place-items-center rounded-lg bg-subtle text-[13px] text-fg-2">No container memory yet</div>;
  return (
    <>
      <div className="flex h-4 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${p.name} ${formatBytes(p.memory)}`).join(", ")}>
        {parts.map((p) => (
          <span key={p.name} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(p.memory / total) * 100}%`, background: colors.get(p.name) }} />
        ))}
      </div>
      <ul className="mt-4 flex flex-col gap-2 text-[13px]">
        {parts.map((p) => (
          <li key={p.name} className="flex items-center gap-2">
            <span aria-hidden className="size-2.5 rounded-sm" style={{ background: colors.get(p.name) }} />
            <span className="flex-1 truncate">{p.name}</span>
            <span className="text-fg-2 tabular-nums">{formatBytes(p.memory)}</span>
            <span className="w-10 text-right text-fg-3 tabular-nums">{Math.round((p.memory / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </>
  );
}
