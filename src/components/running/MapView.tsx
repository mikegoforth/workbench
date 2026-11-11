"use client";

import { useMemo } from "react";
import { CircleAlert, Globe, LoaderCircle, RotateCw, ScrollText, Square } from "lucide-react";
import { ageShort, plural } from "@/lib/format";
import { portNotes, serviceProblem } from "@/lib/runningInsights";
import { layoutStack, NODE_H, NODE_W } from "@/lib/stackLayout";
import type { ComposeStack, PortsResult } from "@/lib/types";
import { serviceState } from "../Docker";
import type { Ctx, Item } from "../model";
import { useServer } from "../ServersView";
import { Button, Card, StatusIcon } from "../ui";
import { ProcessNode, ServiceNode, devCommand, portUrls, urlPort } from "./parts";

/** The faint dot grid behind a stack, like a canvas. */
const DOTS = { backgroundImage: "radial-gradient(var(--color-line) 1px, transparent 1px)", backgroundSize: "16px 16px" };

/**
 * The stack map: one lane per running project, what runs on this computer next
 * to what runs in Docker (with compose depends_on as arrows), problems in
 * plain words, and the localhost ports they all hold.
 */
export default function MapView({ ctx, items, ports }: { ctx: Ctx; items: Item[]; ports: PortsResult | null }) {
  const urls = useMemo(() => portUrls(ports), [ports]);
  return (
    <div className="flex flex-wrap items-start gap-5">
      <div className="flex min-w-0 flex-[999_1_640px] flex-col gap-4">
        {items.map((item) => (
          <Lane key={item.project.name} item={item} ctx={ctx} ports={ports} urls={urls} />
        ))}
      </div>
      <PortsPanel ctx={ctx} items={items} ports={ports} />
    </div>
  );
}

const ZONE_LABEL = "mb-2.5 text-[11px] font-medium tracking-[0.06em] text-fg-3 uppercase";

function Lane({ item, ctx, ports, urls }: { item: Item; ctx: Ctx; ports: PortsResult | null; urls: Map<number, string | null> }) {
  const { project: p, status } = item;
  const { dev, summary, canStop, stop, restart, busy, error } = useServer(p.name, ctx.actions.activity);
  // Stacks with at least one container; a compose file that was never started isn't running.
  const stacks = (dev?.stacks ?? []).filter((st) => st.services.some((s) => s.container));
  const outside = (ports?.ports ?? []).filter((x) => x.owner.kind === "process" && x.owner.project === p.name);
  const problems = stacks
    .flatMap((st) => st.services)
    .filter((s) => ["bad", "warn"].includes(serviceState(s).tone))
    .map((s) => serviceProblem(s))
    .filter((x) => x !== null);
  const devPort = urlPort(dev?.url ?? null);
  const command = dev ? devCommand(dev.steps) : null;

  return (
    <Card aria-label={p.name} className="overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3">
        <StatusIcon status={status} />
        <h2 className="text-[16px] font-medium">
          <button type="button" onClick={() => ctx.actions.open(p.name)} className="text-brand-text hover:underline">
            {p.name}
          </button>
        </h2>
        {p.branch && <span className="rounded-full bg-subtle px-2 py-0.5 font-mono text-[12px] text-fg-2">{p.branch}</span>}
        {p.hidden && <span className="text-[12px] text-fg-3">hidden</span>}
        {summary && summary.total > 0 && <span className="text-[13px] text-fg-2">{summary.up === summary.total ? `All ${summary.total} containers up` : `${summary.up} of ${summary.total} containers up`}</span>}
        <span className="ml-auto flex items-center gap-1">
          <Button size="sm" variant="ghost" icon={ScrollText} onClick={() => ctx.actions.openTab(p.name, "logs")} disabled={!summary?.total}>
            Logs
          </Button>
          <Button size="sm" variant="ghost" icon={busy === "restart" ? LoaderCircle : RotateCw} spin={busy === "restart"} onClick={restart} disabled={!summary?.up || busy !== null}>
            Restart
          </Button>
          <Button size="sm" variant="danger" icon={busy === "stop" ? LoaderCircle : Square} spin={busy === "stop"} onClick={stop} disabled={!canStop || busy !== null} title="Stop the dev process and every container of this project">
            {busy === "stop" ? "Stopping" : "Stop"}
          </Button>
        </span>
        {error && (
          <span role="alert" className="w-full text-[12.5px] font-medium text-bad">
            {error}
          </span>
        )}
      </div>

      <div className="flex flex-wrap">
        <section aria-label="On this computer" className="flex-[1_1_240px] border-line px-4 py-3.5 sm:max-w-71 sm:border-r">
          <h3 className={ZONE_LABEL}>On this computer</h3>
          <div className="flex flex-col gap-2.5">
            {dev?.processRunning && (
              <ProcessNode
                title={dev.task === "install" ? "Installing dependencies" : "Dev server"}
                sub={`${command ?? "Start"}${dev.startedAt ? ` · ${ageShort(dev.startedAt)}` : ""}`}
                port={devPort}
                url={dev.url}
              />
            )}
            {outside.map((x) => (
              <ProcessNode key={x.port} title={x.process ?? "Process"} sub="Started outside Workbench" port={x.port} url={x.url} tone="neutral" />
            ))}
            {!dev?.processRunning && outside.length === 0 && <p className="text-[13px] text-fg-3">{dev ? "Nothing outside Docker." : "Checking…"}</p>}
          </div>
        </section>

        <section aria-label="In Docker" className="min-w-0 flex-[999_1_420px] px-4 py-3.5">
          {stacks.length === 0 ? (
            <>
              <h3 className={ZONE_LABEL}>In Docker</h3>
              <p className="text-[13px] text-fg-3">{dev ? "No containers." : "Checking…"}</p>
            </>
          ) : (
            <div className="flex flex-col gap-4">
              {stacks.map((st) => (
                <StackMap key={`${st.name}\0${st.dir}`} stack={st} urls={urls} />
              ))}
            </div>
          )}
        </section>
      </div>

      {problems.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-line bg-bad-soft px-4 py-3">
          {problems.map((pr) => (
            <p key={pr.text} className="flex items-start gap-2 text-[13px] leading-snug text-fg">
              <CircleAlert aria-hidden size={16} className="mt-px shrink-0 text-bad" />
              <span className="flex-1">{pr.text}</span>
              <button type="button" onClick={() => ctx.actions.openTab(p.name, "logs")} className="shrink-0 text-[13px] font-medium text-bad hover:underline">
                Logs
              </button>
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}

/** One compose stack: its services placed by depends_on, with arrows; a simple row when nothing depends on anything. */
function StackMap({ stack, urls }: { stack: ComposeStack; urls: Map<number, string | null> }) {
  const layout = useMemo(() => layoutStack(stack.services), [stack.services]);
  const where = [stack.files.join(", ") || stack.name, stack.dir ? `in ${stack.dir}` : ""].filter(Boolean).join(" ");
  return (
    <div>
      <h3 className={ZONE_LABEL}>
        In Docker · <span className="font-mono tracking-normal normal-case">{where}</span>
      </h3>
      <div className="overflow-x-auto">
        <div className="rounded-xl bg-bg" style={layout.edges.length ? { ...DOTS, position: "relative", width: layout.width, height: layout.height } : DOTS}>
          {layout.edges.length ? (
            <>
              <svg aria-hidden width={layout.width} height={layout.height} className="absolute inset-0 text-fg-3">
                {layout.edges.map((e) => (
                  <g key={`${e.from}>${e.to}`}>
                    <path d={e.path} fill="none" stroke="currentColor" strokeWidth={1.5} />
                    <path d={e.head} fill="currentColor" />
                  </g>
                ))}
              </svg>
              {layout.nodes.map((n) => {
                const s = stack.services.find((x) => x.name === n.name)!;
                return (
                  <div key={n.name} className="absolute" style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H }}>
                    <ServiceNode service={s} urls={urls} />
                  </div>
                );
              })}
            </>
          ) : (
            <div className="flex flex-wrap gap-3 p-3">
              {stack.services.map((s) => (
                <ServiceNode key={s.name} service={s} urls={urls} />
              ))}
            </div>
          )}
        </div>
      </div>
      {layout.edges.length > 0 && <p className="sr-only">{layout.edges.map((e) => `${e.from} depends on ${e.to}`).join(". ")}.</p>}
    </div>
  );
}

/** Every port the running projects hold, in order, with what stands out. */
function PortsPanel({ ctx, items, ports }: { ctx: Ctx; items: Item[]; ports: PortsResult | null }) {
  const notes = useMemo(() => (ports ? portNotes(ports.ports, new Set(items.map((i) => i.project.name))) : null), [ports, items]);
  const exposed = notes?.rows.filter((r) => r.exposed) ?? [];
  return (
    <Card aria-label="Ports on localhost" className="flex-[1_1_280px] overflow-hidden rounded-2xl lg:max-w-90">
      <div className="px-4 pt-4 pb-2">
        <h2 className="text-[16px] font-medium">Ports on localhost</h2>
        <p className="mt-0.5 text-[13px] text-fg-2">{notes ? `${plural(notes.rows.length, "port")} held by these projects, in order.` : "Checking…"}</p>
      </div>
      {notes && notes.rows.length > 0 && (
        <ol className="pb-2">
          {notes.rows.map((r) => (
            <li key={r.port} className={`flex items-center gap-3 px-4 py-1.5 text-[13px] ${r.exposed ? "bg-warn-soft" : ""}`}>
              <span className="w-12 shrink-0">
                {r.url ? (
                  <a href={r.url} target="_blank" rel="noopener noreferrer" className="font-mono font-medium text-brand-text tabular-nums hover:underline">
                    {r.port}
                  </a>
                ) : (
                  <span className="font-mono font-medium tabular-nums">{r.port}</span>
                )}
              </span>
              <span className="min-w-0 flex-1 truncate">
                <button type="button" onClick={() => ctx.actions.open(r.project)} className="text-fg hover:underline">
                  {r.project}
                </button>
                <span className="text-fg-2"> · {r.what}</span>
              </span>
              {r.exposed && <Globe role="img" aria-label="Reachable from your network" size={14} className="shrink-0 text-warn" />}
            </li>
          ))}
        </ol>
      )}
      {notes && (notes.clusters.length > 0 || notes.nextFree3000 !== null || exposed.length > 0) && (
        <div className="flex flex-col gap-2 border-t border-line px-4 py-3 text-[12.5px] leading-snug text-fg-2">
          {notes.clusters.map((c) => (
            <p key={c.image}>
              <span className="font-medium text-fg">{c.projects} {c.image} servers</span> side by side ({c.ports.join(", ")}), one per project.
            </p>
          ))}
          {notes.nextFree3000 !== null && (
            <p>
              Next free in the 3000s: <span className="font-mono text-fg">{notes.nextFree3000}</span>
            </p>
          )}
          {exposed.length > 0 && (
            <p className="rounded-lg bg-warn-soft px-3 py-2 text-fg">
              <span className="font-medium">{exposed.map((r) => r.port).join(", ")} {exposed.length === 1 ? "is" : "are"} reachable from your network.</span> To keep {exposed.length === 1 ? "it" : "them"} on this computer, publish{" "}
              {exposed.length === 1 ? "it" : "them"} on <span className="font-mono">127.0.0.1</span> in the compose file.
            </p>
          )}
        </div>
      )}
      {notes && notes.rows.length === 0 && <p className="px-4 pb-4 text-[13px] text-fg-3">None of these projects listens on a port.</p>}
      {ctx.docker?.state === "stopped" && (
        <p className="border-t border-line px-4 py-3 text-[12.5px] text-fg-2">
          Docker isn&apos;t running, so container ports aren&apos;t listed.
        </p>
      )}
    </Card>
  );
}
