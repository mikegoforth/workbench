"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, CircleAlert, ExternalLink, LoaderCircle, RotateCw, ScrollText, SquareTerminal } from "lucide-react";
import { ageShort, formatBytes, timeAgo } from "@/lib/format";
import { serviceProblem } from "@/lib/runningInsights";
import type { Tone } from "@/lib/status";
import type { ComposeStack, ContainerLogLine, DevService, DevStatus, PortsResult } from "@/lib/types";
import { serviceState } from "../Docker";
import type { Ctx, Item } from "../model";
import { Button, Card } from "../ui";
import type { UsageSample } from "./data";
import { PortChip, TONE_TEXT, ToneIcon, devCommand, portUrls, urlPort } from "./parts";

interface Props {
  ctx: Ctx;
  items: Item[];
  devs: Record<string, DevStatus>;
  history: Record<string, UsageSample[]>;
  logs: Record<string, ContainerLogLine[]>;
  ports: PortsResult | null;
  actions: { busy: Record<string, "stop" | "restart">; errors: Record<string, string>; restart: (name: string, dev?: DevStatus) => void };
}

type Entry =
  | { key: string; kind: "dev"; project: string; tone: Tone; title: string; sub: string }
  | { key: string; kind: "service"; project: string; tone: Tone; title: string; sub: string; service: DevService; stack: ComposeStack };

/** Everything running as a tree on the left; the selected process or container explained on the right. */
export default function InspectorView({ ctx, items, devs, history, logs, ports, actions }: Props) {
  const urls = useMemo(() => portUrls(ports), [ports]);
  const groups = items.map((item) => {
    const name = item.project.name;
    const dev = devs[name];
    const entries: Entry[] = [];
    if (dev?.processRunning) {
      entries.push({ key: `${name}/dev`, kind: "dev", project: name, tone: "ok", title: dev.task === "install" ? "Installing" : "Dev server", sub: devCommand(dev.steps) ?? "Start" });
    }
    for (const stack of dev?.stacks ?? []) {
      for (const s of stack.services) {
        if (!s.container) continue;
        const st = serviceState(s);
        entries.push({ key: `${name}/${stack.name}/${s.name}`, kind: "service", project: name, tone: st.tone, title: s.name, sub: st.label, service: s, stack });
      }
    }
    return { name, entries };
  });
  const flat = groups.flatMap((g) => g.entries);
  const [picked, setPicked] = useState<string | null>(null);
  const firstProblem = flat.find((e) => e.tone === "bad" || e.tone === "warn");
  const selected = flat.find((e) => e.key === picked) ?? firstProblem ?? flat[0] ?? null;

  return (
    <Card className="flex flex-wrap overflow-hidden rounded-2xl">
      <nav aria-label="Running" className="flex-[1_1_280px] border-line p-2 sm:max-w-85 sm:border-r">
        {groups.map((g) => (
          <div key={g.name} className="mt-1.5 first:mt-0">
            <div className="flex h-8 items-center gap-2 px-3 text-[12px] font-medium tracking-[0.04em] text-fg-2 uppercase">
              <ChevronDown aria-hidden size={13} strokeWidth={2.5} />
              <span className="min-w-0 flex-1 truncate">{g.name}</span>
            </div>
            {g.entries.length === 0 && <p className="px-9 pb-1 text-[12.5px] text-fg-3">{devs[g.name] ? "Nothing Workbench can show" : "Checking…"}</p>}
            {g.entries.map((e) => {
              const active = e.key === selected?.key;
              return (
                <button
                  key={e.key}
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => setPicked(e.key)}
                  className={`my-px flex min-h-10 w-full items-center gap-2.5 rounded-full py-1 pr-3 pl-8 text-left ${active ? "bg-brand-soft" : "hover:bg-hover"}`}
                >
                  <ToneIcon tone={e.tone} label={e.kind === "dev" ? "Running" : e.sub} size={14} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={`truncate text-[14px] ${active ? "font-medium" : ""}`}>{e.title}</span>
                    <span className={`truncate text-[12px] ${e.tone === "bad" || e.tone === "warn" ? TONE_TEXT[e.tone] : "text-fg-2"}`}>{e.sub}</span>
                  </span>
                  {e.kind === "service" && e.service.ports[0] && <span className="font-mono text-[12px] text-fg-2 tabular-nums">{e.service.ports[0]}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <section aria-label={selected?.title ?? "Details"} className="min-w-0 flex-[999_1_480px] p-5 sm:p-6">
        {!selected ? (
          <p className="text-[14px] text-fg-2">Nothing running to inspect.</p>
        ) : selected.kind === "dev" ? (
          <DevDetail ctx={ctx} project={selected.project} dev={devs[selected.project]} />
        ) : (
          <ServiceDetail ctx={ctx} entry={selected} history={history} logs={logs[selected.project] ?? []} urls={urls} dev={devs[selected.project]} actions={actions} />
        )}
      </section>
    </Card>
  );
}

function Header({ crumbs, title, tone, label, children }: { crumbs: string[]; title: string; tone: Tone; label: string; children?: ReactNode }) {
  return (
    <>
      <p className="mb-1 text-[13px] text-fg-2">{crumbs.join(" › ")}</p>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
        <h2 className="text-[24px] leading-tight font-normal">{title}</h2>
        <span className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium ${tone === "bad" ? "bg-bad-soft text-bad" : tone === "warn" ? "bg-warn-soft text-warn" : "bg-ok-soft text-ok"}`}>
          <ToneIcon tone={tone} size={15} />
          {label}
        </span>
        <span className="ml-auto flex flex-wrap gap-1">{children}</span>
      </div>
    </>
  );
}

function ServiceDetail({
  ctx,
  entry,
  history,
  logs,
  urls,
  dev,
  actions,
}: {
  ctx: Ctx;
  entry: Extract<Entry, { kind: "service" }>;
  history: Record<string, UsageSample[]>;
  logs: ContainerLogLine[];
  urls: Map<number, string | null>;
  dev: DevStatus | undefined;
  actions: Props["actions"];
}) {
  const { service: s, stack, project } = entry;
  const st = serviceState(s);
  const problem = st.tone === "bad" || st.tone === "warn" ? serviceProblem(s) : null;
  const samples = s.containerId ? (history[s.containerId] ?? []) : [];
  const limit = s.memoryLimit ?? samples.at(-1)?.memoryLimit ?? null;
  const tail = logs.filter((l) => l.container === s.container).slice(-12);
  const deps = s.dependsOn.map((d) => stack.services.find((x) => x.name === d)).filter((x): x is DevService => !!x);
  const busy = actions.busy[project];
  return (
    <>
      <Header crumbs={[project, stack.files.join(", ") || stack.name]} title={s.name} tone={st.tone} label={st.label}>
        <Button size="sm" variant="ghost" icon={busy === "restart" ? LoaderCircle : RotateCw} spin={busy === "restart"} onClick={() => actions.restart(project, dev)} disabled={!!busy}>
          Restart containers
        </Button>
        <Button size="sm" variant="ghost" icon={ScrollText} onClick={() => ctx.actions.openTab(project, "logs")}>
          All logs
        </Button>
        <Button size="sm" variant="ghost" icon={ExternalLink} onClick={() => ctx.actions.openTab(project, "dev")}>
          Dev environment
        </Button>
      </Header>
      {actions.errors[project] && (
        <p role="alert" className="mt-2 text-[13px] font-medium text-bad">
          {actions.errors[project]}
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[999_1_420px] flex-col gap-5">
          {problem && (
            <Card className="rounded-2xl border-bad-line p-5">
              <p className="text-[12px] font-medium tracking-[0.06em] text-bad uppercase">What&apos;s happening</p>
              <p className="mt-1 flex items-start gap-2 text-[17px] leading-snug">
                <CircleAlert aria-hidden size={20} className="mt-0.5 shrink-0 text-bad" />
                {problem.text}
              </p>
              {s.oomKilled && (
                <p className="mt-2 text-[13.5px] leading-relaxed text-fg-2">
                  Exit code 137 means the kernel stopped it for using too much memory. Raise its limit in the compose file, or find what it loads into memory: its last lines below show what it was doing.
                </p>
              )}
            </Card>
          )}
          <Card className="rounded-2xl p-5">
            <h3 className="text-[15px] font-medium">Memory</h3>
            <p className="mb-3 text-[12.5px] text-fg-2">{samples.length ? `Sampled every 20 s while this page is open${limit ? `, against its ${formatBytes(limit)} limit` : ""}` : "Not running, or no samples yet"}</p>
            <MemoryChart samples={samples} limit={limit} />
          </Card>
          <Card className="overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <h3 className="text-[15px] font-medium">Recent output</h3>
              <button type="button" onClick={() => ctx.actions.openTab(project, "logs")} className="text-[13px] font-medium text-brand-text hover:underline">
                All logs
              </button>
            </div>
            <div className="bg-term px-5 py-3 font-mono text-[12px] leading-relaxed text-term-fg">
              {tail.length === 0 ? (
                <p className="opacity-70">No output in the last few minutes.</p>
              ) : (
                tail.map((l, i) => (
                  <p key={`${l.ts}-${i}`} className={`flex gap-3 ${l.stream === "err" ? "text-bad-dot" : ""}`}>
                    <span className="shrink-0 opacity-60">{new Date(l.ts).toLocaleTimeString()}</span>
                    <span className="min-w-0 wrap-break-word">{l.text}</span>
                  </p>
                ))
              )}
            </div>
          </Card>
        </div>

        <Card className="flex-[1_1_260px] rounded-2xl p-5">
          <h3 className="mb-3 text-[15px] font-medium">Details</h3>
          <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-[13px]">
            <dt className="text-fg-2">Image</dt>
            <dd className="font-mono break-all">{s.image ?? "—"}</dd>
            <dt className="text-fg-2">Container</dt>
            <dd className="font-mono break-all">{s.container}</dd>
            <dt className="text-fg-2">Started</dt>
            <dd>{s.startedAt ? timeAgo(s.startedAt) : "—"}</dd>
            {s.exitCode !== null && (
              <>
                <dt className="text-fg-2">Last exit</dt>
                <dd>
                  {s.exitCode}
                  {s.oomKilled ? " · out of memory" : ""}
                </dd>
              </>
            )}
            <dt className="text-fg-2">Memory limit</dt>
            <dd>{s.memoryLimit ? `${formatBytes(s.memoryLimit)} (compose file)` : "None set"}</dd>
            <dt className="text-fg-2">Ports</dt>
            <dd className="flex flex-wrap gap-1">{s.ports.length ? s.ports.map((port) => <PortChip key={port} port={port} url={urls.get(port)} exposed={s.exposedPorts.includes(port)} />) : "None published"}</dd>
            <dt className="text-fg-2">Depends on</dt>
            <dd className="flex flex-col gap-1">
              {deps.length
                ? deps.map((d) => {
                    const ds = serviceState(d);
                    return (
                      <span key={d.name} className="inline-flex items-center gap-1.5">
                        <ToneIcon tone={ds.tone} label={ds.label} size={12} />
                        {d.name}
                      </span>
                    );
                  })
                : "Nothing"}
            </dd>
          </dl>
        </Card>
      </div>
    </>
  );
}

function DevDetail({ ctx, project, dev }: { ctx: Ctx; project: string; dev: DevStatus | undefined }) {
  if (!dev) return <p className="text-[14px] text-fg-2">Checking…</p>;
  const port = urlPort(dev.url);
  return (
    <>
      <Header crumbs={[project, "On this computer"]} title={dev.task === "install" ? "Installing dependencies" : "Dev server"} tone="ok" label="Running">
        <Button size="sm" variant="ghost" icon={ExternalLink} onClick={() => ctx.actions.openTab(project, "dev")}>
          Dev environment
        </Button>
      </Header>
      <div className="mt-5 flex flex-wrap items-start gap-5">
        <Card className="min-w-0 flex-[999_1_420px] overflow-hidden rounded-2xl">
          <div className="flex items-center gap-2 border-b border-line px-5 py-3">
            <SquareTerminal aria-hidden size={16} className="text-fg-2" />
            <h3 className="text-[15px] font-medium">Output</h3>
          </div>
          <div className="bg-term px-5 py-3 font-mono text-[12px] leading-relaxed text-term-fg">
            {dev.log.length === 0 ? <p className="opacity-70">No output yet.</p> : dev.log.slice(-16).map((line, i) => <p key={i} className="wrap-break-word">{line}</p>)}
          </div>
        </Card>
        <Card className="flex-[1_1_260px] rounded-2xl p-5">
          <h3 className="mb-3 text-[15px] font-medium">Details</h3>
          <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-[13px]">
            <dt className="text-fg-2">Command</dt>
            <dd className="font-mono break-all">{devCommand(dev.steps) ?? "—"}</dd>
            <dt className="text-fg-2">Started</dt>
            <dd>{dev.startedAt ? `${timeAgo(dev.startedAt)} (${ageShort(dev.startedAt)})` : "—"}</dd>
            <dt className="text-fg-2">Serving</dt>
            <dd>{port ? <PortChip port={port} url={dev.url} /> : (dev.url ?? "—")}</dd>
          </dl>
        </Card>
      </div>
    </>
  );
}

const MW = 600;
const MH = 170;
const ML = 44;
const MB = 150;
const MT = 16;

/** Memory over the sampled minutes as a line with a light wash, and the limit as a red rule when there is one. */
function MemoryChart({ samples, limit }: { samples: UsageSample[]; limit: number | null }) {
  const values = samples.map((s) => s.memory ?? 0);
  if (values.length < 2) return <div className="grid h-37.5 place-items-center rounded-xl bg-subtle text-[13px] text-fg-2">{values.length ? `${formatBytes(values[0])} now. The chart fills in over the next minute.` : "No samples yet."}</div>;
  const max = Math.max(limit ?? 0, ...values) * 1.05;
  const x = (i: number) => ML + (i / (values.length - 1)) * (MW - ML);
  const y = (v: number) => MB - (v / max) * (MB - MT);
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i)} ${y(v)}`).join("");
  const last = values[values.length - 1];
  return (
    <svg role="img" aria-label={`Memory over the last ${values.length} samples, ${formatBytes(last)} now${limit ? ` of a ${formatBytes(limit)} limit` : ""}`} viewBox={`0 0 ${MW} ${MH}`} className="block w-full">
      <path d={`M${ML} ${MB}H${MW}`} stroke="var(--color-line-strong)" strokeWidth={1} />
      <path d={`${line}L${x(values.length - 1)} ${MB}L${ML} ${MB}Z`} fill="var(--color-brand)" fillOpacity={0.1} />
      <path d={line} fill="none" stroke="var(--color-brand)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {limit && (
        <>
          <path d={`M${ML} ${y(limit)}H${MW}`} stroke="var(--color-bad)" strokeWidth={1} />
          <text x={ML + 4} y={y(limit) - 5} fontSize={11} fill="var(--color-bad)">
            {formatBytes(limit)} limit
          </text>
        </>
      )}
      <circle cx={x(values.length - 1)} cy={y(last)} r={4.5} fill="var(--color-brand)" stroke="var(--color-surface)" strokeWidth={2} />
      <text x={ML - 6} y={MB + 4} fontSize={11} textAnchor="end" fill="var(--color-fg-2)">0</text>
      <text x={ML - 6} y={MT + 4} fontSize={11} textAnchor="end" fill="var(--color-fg-2)">{formatBytes(max)}</text>
      <text x={MW} y={MH - 2} fontSize={11} textAnchor="end" fill="var(--color-fg-2)">now · {formatBytes(last)}</text>
    </svg>
  );
}
