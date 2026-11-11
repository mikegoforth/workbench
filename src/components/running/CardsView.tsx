"use client";

import { useMemo } from "react";
import { CircleAlert, Container, LoaderCircle, RotateCw, ScrollText, Square, SquareTerminal } from "lucide-react";
import { ageShort } from "@/lib/format";
import { serviceProblem } from "@/lib/runningInsights";
import type { PortsResult } from "@/lib/types";
import { serviceState } from "../Docker";
import type { Ctx, Item } from "../model";
import { useServer } from "../ServersView";
import { Button, Card, StatusIcon } from "../ui";
import { PortChip, TONE_TEXT, ToneIcon, devCommand, portUrls, urlPort } from "./parts";

/** One card per running project: its processes and containers as a list, problems on top, actions at the foot. */
export default function CardsView({ ctx, items, ports }: { ctx: Ctx; items: Item[]; ports: PortsResult | null }) {
  const urls = useMemo(() => portUrls(ports), [ports]);
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] items-start gap-4">
      {items.map((item) => (
        <ProjectCard key={item.project.name} item={item} ctx={ctx} ports={ports} urls={urls} />
      ))}
    </div>
  );
}

const ROW = "flex items-center gap-3 px-4 py-2 text-[14px]";

function ProjectCard({ item, ctx, ports, urls }: { item: Item; ctx: Ctx; ports: PortsResult | null; urls: Map<number, string | null> }) {
  const { project: p, status } = item;
  const { dev, summary, canStop, stop, restart, busy, error } = useServer(p.name, ctx.actions.activity);
  const services = (dev?.stacks ?? []).filter((st) => st.services.some((s) => s.container)).flatMap((st) => st.services.filter((s) => s.container));
  const outside = (ports?.ports ?? []).filter((x) => x.owner.kind === "process" && x.owner.project === p.name);
  const problems = services.filter((s) => ["bad", "warn"].includes(serviceState(s).tone)).map((s) => serviceProblem(s)).filter((x) => x !== null);
  const starts = [dev?.processRunning ? dev.startedAt : null, ...services.filter((s) => serviceState(s).up).map((s) => s.startedAt)].filter((x): x is string => !!x).sort();
  const command = dev ? devCommand(dev.steps) : null;

  return (
    <Card aria-label={p.name} className="flex flex-col overflow-hidden rounded-2xl">
      <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
        <StatusIcon status={status} />
        <h2 className="min-w-0 truncate text-[16px] font-medium">
          <button type="button" onClick={() => ctx.actions.open(p.name)} className="text-brand-text hover:underline">
            {p.name}
          </button>
        </h2>
        {p.branch && <span className="min-w-0 truncate rounded-full bg-subtle px-2 py-0.5 font-mono text-[12px] text-fg-2">{p.branch}</span>}
        {starts[0] && <span className="ml-auto shrink-0 text-[12px] text-fg-2">up {ageShort(starts[0])}</span>}
      </div>

      {problems.length > 0 && (
        <div className="mx-4 mt-3 flex flex-col gap-1 rounded-lg bg-bad-soft px-3 py-2.5">
          {problems.map((pr) => (
            <p key={pr.text} className="flex items-start gap-2 text-[13px] leading-snug text-fg">
              <CircleAlert aria-hidden size={16} className="mt-px shrink-0 text-bad" />
              {pr.text}
            </p>
          ))}
        </div>
      )}

      <ul className="py-1.5">
        {dev?.processRunning && (
          <li className={ROW}>
            <SquareTerminal aria-hidden size={18} className="shrink-0 text-fg-2" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">
                {dev.task === "install" ? "Installing dependencies" : "Dev server"}
                {command && <span className="text-fg-2"> · {command}</span>}
              </span>
              <span className="text-[12px] text-ok">Running{dev.startedAt ? ` · ${ageShort(dev.startedAt)}` : ""}</span>
            </span>
            {urlPort(dev.url) && <PortChip port={urlPort(dev.url)!} url={dev.url} />}
          </li>
        )}
        {outside.map((x) => (
          <li key={x.port} className={ROW}>
            <SquareTerminal aria-hidden size={18} className="shrink-0 text-fg-3" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{x.process ?? "Process"}</span>
              <span className="text-[12px] text-fg-2">Started outside Workbench</span>
            </span>
            <PortChip port={x.port} url={x.url} exposed={x.scope === "network"} />
          </li>
        ))}
        {services.map((s) => {
          const st = serviceState(s);
          return (
            <li key={`${s.container}`} className={ROW}>
              <Container aria-hidden size={18} className="shrink-0 text-fg-2" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate" title={s.image ?? undefined}>
                  {s.name}
                </span>
                <span className={`inline-flex items-center gap-1 text-[12px] ${TONE_TEXT[st.tone]}`}>
                  <ToneIcon tone={st.tone} size={12} />
                  {st.label}
                  {st.up && s.startedAt ? ` · ${ageShort(s.startedAt)}` : ""}
                </span>
              </span>
              <span className="flex shrink-0 gap-1">
                {s.ports.map((port) => (
                  <PortChip key={port} port={port} url={urls.get(port)} exposed={s.exposedPorts.includes(port)} />
                ))}
              </span>
            </li>
          );
        })}
        {!dev && <li className={`${ROW} text-fg-3`}>Checking…</li>}
      </ul>

      <div className="mt-auto flex flex-wrap items-center gap-1 border-t border-line px-3 py-2">
        <Button size="sm" variant="danger" icon={busy === "stop" ? LoaderCircle : Square} spin={busy === "stop"} onClick={stop} disabled={!canStop || busy !== null}>
          {busy === "stop" ? "Stopping" : "Stop"}
        </Button>
        <Button size="sm" variant="ghost" icon={busy === "restart" ? LoaderCircle : RotateCw} spin={busy === "restart"} onClick={restart} disabled={!summary?.up || busy !== null}>
          Restart
        </Button>
        <Button size="sm" variant="ghost" icon={ScrollText} onClick={() => ctx.actions.openTab(p.name, "logs")} disabled={!summary?.total}>
          Logs
        </Button>
        {summary && summary.total > 0 && <span className="ml-auto pr-1 text-[12px] text-fg-2 tabular-nums">{summary.up} of {summary.total} up</span>}
        {error && (
          <span role="alert" className="w-full px-1 text-[12.5px] font-medium text-bad">
            {error}
          </span>
        )}
      </div>
    </Card>
  );
}
