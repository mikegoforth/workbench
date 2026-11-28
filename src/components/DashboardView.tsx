"use client";

import { LoaderCircle, Square } from "lucide-react";
import { leftRunning } from "@/lib/attention";
import { ageShort } from "@/lib/format";
import { serviceState } from "./Docker";
import DoNext from "./DoNext";
import { usePorts } from "./running/parts";
import { Button, PageBody, Panel, StatusIcon, TextButton, TitleBar } from "./ui";
import type { Ctx, Item } from "./model";
import { Serving, useServer } from "./ServersView";

const TODOS_SHOWN = 5;

function ProjectLink({ name, onOpen }: { name: string; onOpen: (name: string) => void }) {
  return (
    <TextButton size="inherit" onClick={() => onOpen(name)} className="block min-w-0 truncate">
      {name}
    </TextButton>
  );
}

function ServerLine({ item, ctx }: { item: Item; ctx: Ctx }) {
  const { dev, stop, busy } = useServer(item.project.name, ctx.actions.activity);
  // When it came up: the dev process, else its oldest running container.
  const since =
    [dev?.processRunning ? dev.startedAt : null, ...(dev?.stacks ?? []).flatMap((st) => st.services).filter((s) => serviceState(s).up).map((s) => s.startedAt)]
      .filter((x): x is string => !!x)
      .sort()[0] ?? null;
  const forgotten = leftRunning(since, item.project.lastCommitDate);
  return (
    <li className="px-5 py-2.5">
      <div className="flex items-center gap-3">
        <StatusIcon status={item.status} size={16} />
        <ProjectLink name={item.project.name} onOpen={ctx.actions.open} />
        <span className="ml-auto min-w-0 truncate text-right">
          <Serving dev={dev} ports={ctx.ports[item.project.name]} />
        </span>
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
 * The Dashboard: what needs you, then what's running and your open todos, in
 * one column. Running and todos only show when there's something in them;
 * counts, recent work and settings live in the sidebar's pages.
 */
export default function DashboardView({ ctx, visible, attention, servers }: { ctx: Ctx; visible: Item[]; attention: Item[]; servers: Item[] }) {
  const { actions: a } = ctx;
  const open = attention.filter((i) => !i.state.parked);
  const ports = usePorts();
  const todos = visible.flatMap(({ project: p }) => (p.todos ?? []).filter((t) => !t.done).map((t) => ({ todo: t, project: p.name })));

  return (
    <>
      <TitleBar title="Dashboard" />
      <PageBody>
        <div className="flex max-w-3xl flex-col gap-6">
          <DoNext ctx={ctx} items={open} ports={ports} />

          {servers.length > 0 && (
            <Panel id="dash-servers" title="Running" bodyClassName="">
              <ul className="divide-y divide-line">
                {servers.map((item) => (
                  <ServerLine key={item.project.name} item={item} ctx={ctx} />
                ))}
              </ul>
            </Panel>
          )}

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
        </div>
      </PageBody>
    </>
  );
}
