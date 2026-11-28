"use client";

import { useEffect, useMemo, useState } from "react";
import { Pause, Play, Search } from "lucide-react";
import { lineKind, type LineKind as Kind } from "@/lib/runningInsights";
import type { Tone } from "@/lib/status";
import type { ContainerLogLine, DevStatus } from "@/lib/types";
import { serviceState } from "../Docker";
import type { Ctx, Item } from "../model";
import { Button, Card, Segmented } from "../ui";
import { ToneIcon, devCommand, urlPort } from "./parts";

interface Props {
  ctx: Ctx;
  items: Item[];
  devs: Record<string, DevStatus>;
  logs: Record<string, ContainerLogLine[]>;
  colors: Map<string, string>;
  paused: boolean;
  onPause: (paused: boolean) => void;
}

type Level = "all" | "warn" | "error";

interface Stream {
  key: string;
  project: string;
  name: string;
  meta: string;
  tone: Tone;
  /** Lines with times (containers) or without (the dev server's output). */
  lines: { ts: string | null; text: string; kind: Kind }[];
}

const WINDOW_MS = 15 * 60_000;
const BINS = 45;
/** Lines this close to the latest error count as the same moment. */
const NEAR_MS = 2000;

/** Every stream's live output side by side, a strip of activity over 15 minutes, and the latest error lined up across streams. */
export default function LogsView({ ctx, items, devs, logs, colors, paused, onPause }: Props) {
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<Level>("all");

  const streams = useMemo(() => {
    const out: Stream[] = [];
    for (const item of items) {
      const name = item.project.name;
      const dev = devs[name];
      if (dev?.processRunning) {
        const port = urlPort(dev.url);
        out.push({
          key: `${name}/dev`,
          project: name,
          name: devCommand(dev.steps) ?? "Dev server",
          meta: `dev server${port ? ` · ${port}` : ""}`,
          tone: "ok",
          lines: dev.log.map((text) => ({ ts: null, text, kind: lineKind(text) })),
        });
      }
      for (const stack of dev?.stacks ?? []) {
        for (const s of stack.services) {
          if (!s.container) continue;
          out.push({
            key: `${name}/${s.container}`,
            project: name,
            name: s.name,
            meta: `container${s.ports[0] ? ` · ${s.ports[0]}` : ""}`,
            tone: serviceState(s).tone,
            lines: (logs[name] ?? []).filter((l) => l.container === s.container).map((l) => ({ ts: l.ts, text: l.text, kind: lineKind(l.text) })),
          });
        }
      }
    }
    return out;
  }, [items, devs, logs]);

  // The latest error with a time, and the other streams that errored within 2 s of it.
  const moment = useMemo(() => {
    let latest: { at: number; stream: Stream } | null = null;
    for (const st of streams) {
      for (const l of st.lines) {
        if (l.kind !== "error" || !l.ts) continue;
        const at = Date.parse(l.ts);
        if (!latest || at > latest.at) latest = { at, stream: st };
      }
    }
    if (!latest) return null;
    const near = streams.filter((st) => st !== latest!.stream && st.lines.some((l) => l.kind === "error" && l.ts && Math.abs(Date.parse(l.ts) - latest!.at) <= NEAR_MS));
    return { at: latest.at, stream: latest.stream, near };
  }, [streams]);

  const now = useNow(5000);
  const q = query.trim().toLowerCase();
  const show = (l: Stream["lines"][number]) => (level === "all" || (level === "warn" ? l.kind !== "info" : l.kind === "error")) && (!q || l.text.toLowerCase().includes(q));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="flex h-10 max-w-115 flex-[1_1_300px] items-center gap-2 rounded-full border border-line-strong bg-surface px-3.5 text-[14px] text-fg-2">
          <Search aria-hidden size={16} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search every stream" aria-label="Search every stream" className="min-w-0 flex-1 bg-transparent text-fg outline-none" />
        </label>
        <Segmented<Level>
          label="Show"
          value={level}
          onChange={setLevel}
          items={[
            { id: "all", label: "Everything" },
            { id: "warn", label: "Warnings and errors" },
            { id: "error", label: "Errors" },
          ]}
        />
        <span className="ml-auto">
          <Button variant="secondary" icon={paused ? Play : Pause} onClick={() => onPause(!paused)}>
            {paused ? "Resume" : "Pause"}
          </Button>
        </span>
      </div>

      <Card className="rounded-2xl p-4">
        <div className="mb-2.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="text-[15px] font-medium">Activity</h2>
          <span className="text-[13px] text-fg-2">lines per 20 s, last 15 minutes</span>
          <span className="ml-auto flex gap-3.5 text-[12px] text-fg-2">
            <Key className="bg-brand opacity-40">Lines</Key>
            <Key className="bg-warn-dot">Warnings</Key>
            <Key className="bg-bad-dot">Errors</Key>
          </span>
        </div>
        <div className="flex flex-col gap-1">
          {streams.filter((st) => st.lines.some((l) => l.ts)).map((st) => (
            <ActivityRow key={st.key} stream={st} now={now} color={colors.get(st.project)} moment={moment?.at ?? null} />
          ))}
          {!streams.some((st) => st.lines.some((l) => l.ts)) && <p className="py-2 text-[13px] text-fg-2">{paused ? "Paused." : "Waiting for container output…"}</p>}
        </div>
        {moment && (
          <p className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-brand-soft px-3 py-2.5 text-[13px] text-fg">
            <span>
              <span className="font-medium">{new Date(moment.at).toLocaleTimeString()}</span> · latest error, in {moment.stream.name} ({moment.stream.project})
              {moment.near.length > 0 ? `; ${moment.near.map((s) => s.name).join(" and ")} errored within 2 s.` : "."} Lines from that moment are marked below.
            </span>
          </p>
        )}
      </Card>

      {streams.length === 0 ? (
        <Card className="rounded-2xl p-6 text-[14px] text-fg-2">Nothing running is writing output.</Card>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] gap-3.5">
          {streams.map((st) => {
            const lines = st.lines.filter(show).slice(-14);
            const errors = st.lines.filter((l) => l.kind === "error").length;
            return (
              <article key={st.key} aria-label={`${st.name} output`} className="flex h-85 flex-col overflow-hidden rounded-2xl bg-term text-term-fg">
                <div className="flex items-center gap-2 border-b border-white/10 px-3.5 py-2.5">
                  <ToneIcon tone={st.tone} label={st.tone === "bad" ? "Failing" : st.tone === "warn" ? "Needs a look" : "Running"} size={14} />
                  <h3 className="truncate text-[14px] font-medium">{st.name}</h3>
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] opacity-80">
                    <span aria-hidden className="size-2 rounded-full" style={{ background: colors.get(st.project) }} />
                    <button type="button" onClick={() => ctx.actions.open(st.project)} className="hover:underline">
                      {st.project}
                    </button>
                  </span>
                  <span className="ml-auto shrink-0 font-mono text-[11.5px] opacity-60">{st.meta}</span>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto py-2 font-mono text-[12px] leading-[1.7]">
                  {lines.length === 0 ? (
                    <p className="px-3.5 opacity-60">{st.lines.length ? "No lines match." : "No output yet."}</p>
                  ) : (
                    lines.map((l, i) => {
                      const marked = moment && l.ts && Math.abs(Date.parse(l.ts) - moment.at) <= NEAR_MS;
                      return (
                        <p key={`${l.ts}-${i}`} className={`flex gap-2.5 px-3.5 ${marked ? "bg-white/10 shadow-[inset_2px_0_0_var(--color-brand)]" : ""} ${l.kind === "error" ? "text-bad-dot" : l.kind === "warn" ? "text-warn-dot" : ""}`}>
                          {l.ts && <span className="shrink-0 opacity-50">{new Date(l.ts).toLocaleTimeString()}</span>}
                          <span className="min-w-0 truncate" title={l.text}>
                            {l.text}
                          </span>
                        </p>
                      );
                    })
                  )}
                </div>
                <div className="flex items-center gap-2 border-t border-white/10 px-3.5 py-1.5 text-[11.5px] opacity-70">
                  <span className="flex-1">
                    {st.lines.length} lines{errors ? ` · ${errors} ${errors === 1 ? "error" : "errors"}` : ""}
                  </span>
                  <span>{paused ? "Paused" : "Following"}</span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** The current time, refreshed every `ms` so the activity strip slides along. */
function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

function Key({ className, children }: { className: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`size-2.5 rounded-sm ${className}`} />
      {children}
    </span>
  );
}

/** One stream's lines per 20 s over the last 15 minutes; the busiest bin fills the height. */
function ActivityRow({ stream, now, color, moment }: { stream: Stream; now: number; color?: string; moment: number | null }) {
  const bins = Array.from({ length: BINS }, () => ({ n: 0, kind: "info" as Kind }));
  for (const l of stream.lines) {
    if (!l.ts) continue;
    const age = now - Date.parse(l.ts);
    if (age < 0 || age >= WINDOW_MS) continue;
    const b = bins[BINS - 1 - Math.floor(age / (WINDOW_MS / BINS))];
    b.n++;
    if (l.kind === "error" || (l.kind === "warn" && b.kind === "info")) b.kind = l.kind;
  }
  const max = Math.max(1, ...bins.map((b) => b.n));
  const momentBin = moment !== null && now - moment < WINDOW_MS ? BINS - 1 - Math.floor((now - moment) / (WINDOW_MS / BINS)) : -1;
  return (
    <div className="flex h-6 items-end">
      <span className="flex h-6 w-38 shrink-0 items-center gap-2 truncate pr-2 text-[12.5px]">
        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color }} />
        <span className="truncate">{stream.name}</span>
      </span>
      <span className="flex h-5.5 flex-1 items-end gap-0.5" role="img" aria-label={`${stream.name}: ${stream.lines.length} lines`}>
        {bins.map((b, i) => (
          <span
            key={i}
            className={`flex-1 rounded-t-[2px] ${b.kind === "error" ? "bg-bad-dot" : b.kind === "warn" ? "bg-warn-dot" : "bg-brand opacity-40"} ${i === momentBin ? "outline-2 outline-brand" : ""}`}
            style={{ height: b.n ? `${Math.max(12, (b.n / max) * 100)}%` : "2px" }}
          />
        ))}
      </span>
    </div>
  );
}
