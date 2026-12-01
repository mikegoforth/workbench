"use client";

import { History, LoaderCircle, Play, Square } from "lucide-react";
import { leftRunning } from "@/lib/attention";
import { ageShort, timeAgo } from "@/lib/format";
import type { ComposeStack, RecentProject } from "@/lib/types";
import { serviceState } from "./Docker";
import AlertsTile from "./AlertsTile";
import { Tile, TileGrid } from "./tiles";
import PullRequestsTile from "./PullRequestsTile";
import type { PullRequestsState } from "./PullRequestsView";
import { Button, PageBody, Panel, StatusDot, StatusIcon, TextButton } from "./ui";
import type { Ctx, Item } from "./model";
import { Serving, useServer } from "./ServersView";
import { usePreferences } from "./usePreferences";
import WorkCalendar from "./WorkCalendar";
import CleanupTile from "./CleanupTile";

const TODOS_SHOWN = 5;

function ProjectLink({ name, onOpen }: { name: string; onOpen: (name: string) => void }) {
  return (
    <TextButton size="inherit" onClick={() => onOpen(name)} className="block min-w-0 truncate">
      {name}
    </TextButton>
  );
}

/**
 * What's actually running in a project: each container that's up, with a dot
 * for its health and its own published ports (amber when open to your network).
 */
function UpContainers({ stacks }: { stacks: ComposeStack[] }) {
  const up = stacks.flatMap((st) => st.services.filter((s) => s.container && serviceState(s).up).map((s) => ({ stack: st.name, s, state: serviceState(s) })));
  return (
    <ul aria-label="Containers" className="flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-0.5 text-[12.5px] leading-5">
      {up.map(({ stack, s, state }) => (
        <li key={`${stack}/${s.name}`} className="flex items-center gap-1.5" title={`${s.name} · ${state.label}`}>
          <StatusDot tone={state.tone} />
          <span className="text-fg">{s.name}</span>
          <span className="sr-only">, {state.label}</span>
          {s.ports.map((port) =>
            s.exposedPorts.includes(port) ? (
              <span key={port} className="font-mono text-warn" title="Open to your network">
                :{port}
                <span className="sr-only"> (open to your network)</span>
              </span>
            ) : (
              <span key={port} className="font-mono text-fg-2">
                :{port}
              </span>
            )
          )}
        </li>
      ))}
    </ul>
  );
}

function ServerLine({ item, ctx, className = "px-5 py-2.5" }: { item: Item; ctx: Ctx; className?: string }) {
  const { dev, stop, busy } = useServer(item.project.name, ctx.actions.activity);
  // When it came up: the dev process, else its oldest running container.
  const since =
    [dev?.processRunning ? dev.startedAt : null, ...(dev?.stacks ?? []).flatMap((st) => st.services).filter((s) => serviceState(s).up).map((s) => s.startedAt)]
      .filter((x): x is string => !!x)
      .sort()[0] ?? null;
  const forgotten = leftRunning(since, item.project.lastCommitDate);
  const stacks = dev?.stacks ?? [];
  const hasUp = stacks.some((st) => st.services.some((s) => s.container && serviceState(s).up));
  // The containers carry their own ports; the right side is for the dev server's address (or "Checking…").
  const serving = !hasUp || !!dev?.url || dev?.task === "install";
  return (
    <li className={className}>
      <div className="flex items-start gap-3 leading-5">
        <span className="flex h-5 shrink-0 items-center">
          <StatusIcon status={item.status} size={16} />
        </span>
        <span className={`min-w-0 ${hasUp ? "max-w-[40%] shrink-0" : "flex-1"}`}>
          <ProjectLink name={item.project.name} onOpen={ctx.actions.open} />
        </span>
        {hasUp && <UpContainers stacks={stacks} />}
        {serving && (
          <span className="ml-auto min-w-0 truncate text-right">
            <Serving dev={dev} ports={ctx.ports[item.project.name]} />
          </span>
        )}
      </div>
      {forgotten && since && (
        <div className="mt-1 flex flex-wrap items-center gap-2 pl-7 text-[12.5px]">
          <span className="flex-1 text-warn">Up {ageShort(since)} with no commits since. Left running?</span>
          <Button size="sm" variant="ghost" icon={busy === "stop" ? LoaderCircle : Square} spin={busy === "stop"} disabled={busy !== null} onClick={stop} title="Stop the dev process and every container of this project">
            {busy === "stop" ? "Stopping" : "Stop"}
          </Button>
        </div>
      )}
    </li>
  );
}

/**
 * The Dashboard: tiles on one grid (tiles.tsx), then your open todos. First
 * what's going on now: three counters (Alerts, Pull requests, Cleanup) and
 * what's running (3:1); then your work: the calendar (4:2, unless it's off in
 * Preferences) beside the projects you opened last (2:2). Open todos only show
 * when there are some.
 */
/** As many as Workbench keeps; the tile scrolls if they don't fit. */
const RECENT_SHOWN = 10;

export default function DashboardView({
  ctx,
  visible,
  attention,
  servers,
  recent,
  prs,
}: {
  ctx: Ctx;
  visible: Item[];
  attention: Item[];
  servers: Item[];
  /** Projects opened in Workbench, most recent first. */
  recent: RecentProject[];
  prs: PullRequestsState;
}) {
  const { actions: a } = ctx;
  // The last few opened that still exist (a folder can go, or leave the project folders).
  const recentItems = recent
    .map((r) => ({ at: r.at, item: ctx.items.find((i) => i.project.name === r.name) }))
    .filter((r): r is { at: string; item: Item } => !!r.item)
    .slice(0, RECENT_SHOWN);
  const todos = visible.flatMap(({ project: p }) => (p.todos ?? []).filter((t) => !t.done).map((t) => ({ todo: t, project: p.name })));
  const calendar = usePreferences()?.preferences.calendar ?? "work";

  return (
    <>
      {/* No title bar: the cards lead. The heading stays for screen readers. */}
      <h1 className="sr-only">Dashboard</h1>
      <PageBody className="space-y-6">
        {/*
          Two bands that fill the grid exactly. Right now: three counters and what's running
          (6 across: 1+1+1+3; 4 across: 1+1+2, then Running the full row). Your work: the
          calendar beside the projects you opened last (4+2). Every tile keeps its place,
          empty or not, so nothing shifts when something starts or stops.
        */}
        <TileGrid label="At a glance">
          <AlertsTile items={attention} counting={!ctx.scannedAt} onOpen={() => a.go("attention")} />
          <PullRequestsTile prs={prs} onOpen={() => a.go("pulls")} />
          <CleanupTile ctx={ctx} recent={recent} />
          <Tile
            span="col-span-2 @lg:col-span-4 @5xl:col-span-3"
            icon={Play}
            title="Running"
            tone={servers.length > 0 ? "ok" : "neutral"}
            action={servers.length > 0 ? <span className="text-[12.5px] text-fg-3 tabular-nums">{servers.length}</span> : undefined}
          >
            {servers.length > 0 ? (
              <ul className="-mx-4 mt-3 min-h-0 flex-1 divide-y divide-line overflow-y-auto border-t border-line">
                {servers.map((item) => (
                  <ServerLine key={item.project.name} item={item} ctx={ctx} className="px-4 py-2" />
                ))}
              </ul>
            ) : (
              <p className="mt-auto text-[12.5px] text-fg-3">Nothing running. Start a project&apos;s dev environment and it shows up here.</p>
            )}
          </Tile>
          {calendar === "work" && <WorkCalendar ctx={ctx} />}
          <Tile w={2} h={2} icon={History} title="Recently opened">
            {recentItems.length > 0 ? (
              <ul className="-mx-4 mt-3 min-h-0 flex-1 divide-y divide-line overflow-y-auto border-t border-line">
                {recentItems.map(({ at, item }) => (
                  <li key={item.project.name} className="flex items-center gap-3 px-4 py-2">
                    <StatusIcon status={item.status} size={16} />
                    <span className="min-w-0 flex-1 text-[13.5px]">
                      <ProjectLink name={item.project.name} onOpen={a.open} />
                    </span>
                    <span className="shrink-0 text-[12px] text-fg-3 tabular-nums">{timeAgo(at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-auto text-[12.5px] text-fg-3">Projects you open show up here.</p>
            )}
          </Tile>
        </TileGrid>

        {todos.length > 0 && (
          <Panel id="dash-todos" title="Open todos" bodyClassName="">
            <ul className="divide-y divide-line">
              {todos.slice(0, TODOS_SHOWN).map(({ todo, project }) => (
                <li key={todo.id} className="flex items-center gap-3 px-5 py-2.5">
                  <input
                    type="checkbox"
                    checked={false}
                    onChange={() => a.toggleTodo(project, todo.id)}
                    aria-label={`Mark "${todo.text}" done`}
                    className="size-4 shrink-0 accent-brand"
                  />
                  <span className="min-w-0 flex-1 truncate text-[13.5px] text-fg">{todo.text}</span>
                  <span className="shrink-0 text-[12.5px]">
                    <ProjectLink name={project} onOpen={a.open} />
                  </span>
                </li>
              ))}
              {todos.length > TODOS_SHOWN && (
                <li className="px-5 py-2.5">
                  <TextButton onClick={() => a.go("todos")}>{todos.length - TODOS_SHOWN} more in Todos</TextButton>
                </li>
              )}
            </ul>
          </Panel>
        )}
      </PageBody>
    </>
  );
}
