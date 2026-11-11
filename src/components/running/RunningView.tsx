"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { RefreshCw, Server } from "lucide-react";
import type { Ctx, Item } from "../model";
import { Button, Card, EmptyState, PageBody, Segmented, TitleBar } from "../ui";
import CardsView from "./CardsView";
import { projectColors, useDevs, useLogs, useProjectActions, useUsageHistory } from "./data";
import InspectorView from "./InspectorView";
import LogsView from "./LogsView";
import MapView from "./MapView";
import MonitorView from "./MonitorView";
import { usePorts } from "./parts";

export type RunningMode = "cards" | "monitor" | "map" | "inspector" | "logs";

const MODES: { id: RunningMode; label: string }[] = [
  { id: "cards", label: "Cards" },
  { id: "monitor", label: "Monitor" },
  { id: "map", label: "Map" },
  { id: "inspector", label: "Inspector" },
  { id: "logs", label: "Logs" },
];

/** Which view the Running page last showed, per computer (a convenience; Map when unset). */
const STORE = "workbench-running-view";
const CHANGE_EVENT = "workbench-running-view-change";
/** The choice made this session, so it sticks even when storage is blocked. */
let chosen: RunningMode | null = null;

const isMode = (v: unknown): v is RunningMode => MODES.some((m) => m.id === v);

function readMode(): RunningMode {
  if (chosen) return chosen;
  try {
    const saved = localStorage.getItem(STORE);
    return isMode(saved) ? saved : "map";
  } catch {
    return "map";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function chooseMode(m: RunningMode) {
  chosen = m;
  try {
    localStorage.setItem(STORE, m);
  } catch {
    // Not remembered across launches; this session still keeps it.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * The Running page: everything running for any project, shown five ways.
 * Map is the default. Data is fetched only for the views that need it, except
 * CPU and memory, which keep sampling while the page is open so the Monitor
 * and Inspector charts have history when you switch to them.
 */
export default function RunningView({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const mode = useSyncExternalStore(subscribe, readMode, () => "map" as RunningMode);

  const names = useMemo(() => items.map((i) => i.project.name), [items]);
  const ports = usePorts();
  const wantsDevs = mode === "monitor" || mode === "inspector" || mode === "logs";
  const devs = useDevs(wantsDevs ? names : []);
  const usage = useUsageHistory(ctx.docker?.state === "running" && names.length > 0);
  const [paused, setPaused] = useState(false);
  const logs = useLogs(mode === "inspector" || mode === "logs" ? names : [], paused);
  const actions = useProjectActions(ctx.actions.activity);
  const colors = useMemo(() => projectColors(names), [names]);

  return (
    <>
      <TitleBar
        title="Running"
        actions={
          <>
            <Segmented<RunningMode> label="View" items={MODES} value={mode} onChange={chooseMode} />
            <Button variant="ghost" icon={RefreshCw} onClick={ctx.actions.activity}>
              Refresh
            </Button>
          </>
        }
      />
      <PageBody>
        <p className="mb-4 text-[13.5px] text-fg-2">
          Dev servers, scripts and containers running for any project in {ctx.projectsDir}, including hidden ones and stacks started outside Workbench.
        </p>
        {items.length === 0 ? (
          <Card>
            <EmptyState icon={Server} title="Nothing running">
              Open a project and press Start (or S) to run its dev environment.
            </EmptyState>
          </Card>
        ) : mode === "cards" ? (
          <CardsView ctx={ctx} items={items} ports={ports} />
        ) : mode === "monitor" ? (
          <MonitorView ctx={ctx} items={items} devs={devs} usage={usage} ports={ports} colors={colors} />
        ) : mode === "inspector" ? (
          <InspectorView ctx={ctx} items={items} devs={devs} history={usage.history} logs={logs} ports={ports} actions={actions} />
        ) : mode === "logs" ? (
          <LogsView ctx={ctx} items={items} devs={devs} logs={logs} colors={colors} paused={paused} onPause={setPaused} />
        ) : (
          <MapView ctx={ctx} items={items} ports={ports} />
        )}
      </PageBody>
    </>
  );
}
