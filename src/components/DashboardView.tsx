"use client";

import { Fragment } from "react";
import {
  ArrowRight,
  CircleCheck,
  FileDiff,
  FolderGit2,
  GitCommitHorizontal,
  Info,
  ListTodo,
  RefreshCw,
  Server,
  ShieldCheck,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { ageShort, dayBucket, timeAgo, type DayBucket } from "@/lib/format";
import { changedCount } from "@/lib/status";
import { Button, EmptyState, PageBody, Panel, PropertyList, ReasonBadge, StatusIcon, TextButton, TitleBar } from "./ui";
import type { Counts, Ctx, Item, View } from "./model";
import { ReasonActions } from "./AttentionView";
import { Serving, useServer } from "./ServersView";

function GoTo({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex h-8 items-center gap-2 rounded px-2.5 text-[13px] font-medium text-brand-text hover:bg-brand-soft">
      <ArrowRight aria-hidden size={15} strokeWidth={2.25} />
      {label}
    </button>
  );
}

function ProjectLink({ name, onOpen }: { name: string; onOpen: (name: string) => void }) {
  return (
    <button type="button" onClick={() => onOpen(name)} className="min-w-0 truncate text-left font-medium text-brand-text hover:underline">
      {name}
    </button>
  );
}

function ServerLine({ item, ctx }: { item: Item; ctx: Ctx }) {
  const { dev } = useServer(item.project.name, ctx.actions.activity);
  return (
    <li className="flex items-center gap-3 px-5 py-3">
      <StatusIcon status={item.status} size={16} />
      <ProjectLink name={item.project.name} onOpen={ctx.actions.open} />
      <span className="ml-auto min-w-0 truncate text-right">
        <Serving dev={dev} ports={ctx.ports[item.project.name]} />
      </span>
    </li>
  );
}

/** CI across the visible GitHub repos: how many pass, fail or are still running. */
function ciTally(items: Item[], ctx: Ctx) {
  const tally = { pass: 0, fail: 0, running: 0, repos: 0 };
  for (const i of items) {
    const g = ctx.overview?.entries[i.project.name]?.github;
    if (!g) continue;
    tally.repos++;
    if (g.ci === "SUCCESS") tally.pass++;
    else if (g.ci === "FAILURE" || g.ci === "ERROR") tally.fail++;
    else if (g.ci === "PENDING" || g.ci === "EXPECTED") tally.running++;
  }
  return tally;
}

type StatTone = "ok" | "warn" | "bad" | undefined;
const STAT_VALUE: Record<NonNullable<StatTone>, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad" };

/** One figure in the summary strip; the whole cell is the link to its page. */
function Stat({ icon: Icon, label, value, detail, tone, onClick }: { icon: LucideIcon; label: string; value: string; detail?: string; tone?: StatTone; onClick: () => void }) {
  return (
    <li className="min-w-0">
      <button type="button" onClick={onClick} className="flex h-full w-full flex-col gap-1 px-3 py-3.5 text-left hover:bg-hover sm:px-5">
        <span className="flex items-center gap-2 text-[12.5px] text-fg-2">
          <Icon aria-hidden size={15} strokeWidth={2} className="shrink-0 text-fg-3" />
          {label}
        </span>
        <span className={`text-[24px] leading-tight font-normal tabular-nums ${tone ? STAT_VALUE[tone] : "text-fg"}`}>{value}</span>
        {detail && <span className="truncate text-[12px] text-fg-2">{detail}</span>}
      </button>
    </li>
  );
}

const BUCKETS: DayBucket[] = ["Today", "Yesterday", "This week", "Earlier"];

export default function DashboardView({ ctx, counts, visible, attention, servers }: { ctx: Ctx; counts: Counts; visible: Item[]; attention: Item[]; servers: Item[] }) {
  const { actions: a } = ctx;
  const go = (v: View) => () => a.go(v);
  const open = attention.filter((i) => !i.state.parked);
  const recent = visible
    .filter((i) => i.project.lastCommitDate)
    .sort((x, y) => Date.parse(y.project.lastCommitDate!) - Date.parse(x.project.lastCommitDate!))
    .slice(0, 10);
  const byDay = BUCKETS.map((bucket) => ({ bucket, items: recent.filter((i) => dayBucket(i.project.lastCommitDate!) === bucket) })).filter((g) => g.items.length);
  const todos = visible.flatMap(({ project: p }) => (p.todos ?? []).filter((t) => !t.done).map((t) => ({ todo: t, project: p.name })));
  const filesChanged = visible.reduce((n, i) => n + changedCount(i.project), 0);
  const total = ctx.items.length;
  const ci = ciTally(visible, ctx);
  const ciValue = !ctx.overview ? "…" : ctx.overview.githubError ? "—" : ci.repos ? `${ci.pass} of ${ci.repos}` : "—";
  const ciDetail = !ctx.overview
    ? "Asking GitHub…"
    : ctx.overview.githubError
      ? "GitHub unavailable"
      : ci.repos
        ? [ci.fail && `${ci.fail} failing`, ci.running && `${ci.running} running`].filter(Boolean).join(" · ") || "all passing"
        : "no GitHub repos";

  return (
    <>
      <TitleBar
        title="Dashboard"
        actions={
          <Button variant="ghost" icon={RefreshCw} spin={ctx.scanning} disabled={ctx.scanning} onClick={a.rescan}>
            Refresh
          </Button>
        }
      />
      <PageBody>
        <section aria-label="Summary" className="mb-6 overflow-hidden rounded-lg border border-line bg-surface">
          {/* Only figures with no panel below; the panels carry their own counts. The 1px gap over the line color draws the dividers. */}
          <ul className="grid grid-cols-3 gap-px bg-line [&>li]:bg-surface">
            <Stat icon={FolderGit2} label="Projects" value={String(counts.projects)} detail={counts.hidden ? `${counts.hidden} hidden` : "none hidden"} onClick={go("projects")} />
            <Stat icon={ShieldCheck} label="CI passing" value={ciValue} detail={ciDetail} tone={ci.fail ? "bad" : undefined} onClick={go("projects")} />
            <Stat icon={FileDiff} label="Uncommitted" value={String(counts.changes)} detail={counts.changes ? `${filesChanged} files changed` : "all committed"} onClick={go("projects")} />
          </ul>
        </section>

        <div className="flex flex-wrap items-start gap-6">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
            <Panel
              id="dash-attention"
              title="Needs attention"
              icon={TriangleAlert}
              count={open.length}
              countTone={open.length ? "warn" : undefined}
              bodyClassName=""
              footer={<GoTo label={`View all issues${attention.length > open.length ? ` (${attention.length - open.length} parked)` : ""}`} onClick={go("attention")} />}
            >
              {open.length === 0 ? (
                <EmptyState icon={CircleCheck} title="All clear">
                  No failing CI, conflicts, reviews or out-of-sync branches.
                </EmptyState>
              ) : (
                <ul className="divide-y divide-line">
                  {open.slice(0, 5).map((item) => (
                    <li key={item.project.name} className="flex items-start gap-3 px-5 py-3.5">
                      <span className="pt-0.5">
                        <StatusIcon status={item.status} size={16} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <ProjectLink name={item.project.name} onOpen={a.open} />
                        <div className="mt-1 flex flex-wrap gap-1">
                          {item.state.reasons
                            .filter((r) => r.severity !== "note")
                            .map((r) => (
                              <ReasonBadge key={r.id} reason={r} />
                            ))}
                        </div>
                      </div>
                      <span className="flex shrink-0 gap-1">
                        <ReasonActions item={item} ctx={ctx} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel
              id="dash-servers"
              title="Running"
              icon={Server}
              count={servers.length}
              countTone={servers.length ? "ok" : undefined}
              bodyClassName=""
              footer={<GoTo label="See everything running" onClick={go("servers")} />}
            >
              {servers.length === 0 ? (
                <EmptyState icon={Server} title="Nothing running">
                  Open a project and press Start.
                </EmptyState>
              ) : (
                <ul className="divide-y divide-line">
                  {servers.map((item) => (
                    <ServerLine key={item.project.name} item={item} ctx={ctx} />
                  ))}
                </ul>
              )}
            </Panel>

            <Panel
              id="dash-todos"
              title="Open todos"
              icon={ListTodo}
              count={todos.length}
              bodyClassName=""
              footer={<GoTo label="Go to Todos" onClick={go("todos")} />}
            >
              {todos.length === 0 ? (
                <EmptyState icon={ListTodo} title="No open todos">
                  Add them on a project&apos;s Details tab.
                </EmptyState>
              ) : (
                <ul className="divide-y divide-line">
                  {todos.slice(0, 6).map(({ todo, project }) => (
                    <li key={todo.id} className="flex items-center gap-3 px-5 py-3">
                      <input
                        type="checkbox"
                        checked={false}
                        onChange={() => a.toggleTodo(project, todo.id)}
                        aria-label={`Mark "${todo.text}" done`}
                        className="size-4 shrink-0 accent-brand"
                      />
                      <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{todo.text}</span>
                      <span className="shrink-0 text-[12px]">
                        <ProjectLink name={project} onOpen={a.open} />
                      </span>
                    </li>
                  ))}
                  {todos.length > 6 && (
                    <li className="px-5 py-2.5 text-[12.5px] text-fg-3">
                      <TextButton onClick={go("todos")}>{todos.length - 6} more</TextButton>
                    </li>
                  )}
                </ul>
              )}
            </Panel>
          </div>

          <aside aria-label="Activity and workspace" className="flex min-w-0 flex-[1_1_300px] flex-col gap-6 lg:max-w-100">
            <Panel id="dash-activity" title="Recent activity" icon={GitCommitHorizontal} bodyClassName="" footer={<GoTo label="View activity" onClick={go("activity")} />}>
              {byDay.length === 0 ? (
                <EmptyState icon={GitCommitHorizontal} title="No commits yet" />
              ) : (
                <div className="pb-1">
                  {byDay.map(({ bucket, items }) => (
                    <Fragment key={bucket}>
                      <h3 className="px-5 pt-3.5 pb-1 text-[11px] font-medium tracking-[0.06em] text-fg-3 uppercase">{bucket}</h3>
                      <ul>
                        {items.map(({ project: p }) => (
                          <li key={p.name} className="px-5 py-2">
                            <div className="flex items-baseline gap-3">
                              <ProjectLink name={p.name} onOpen={a.open} />
                              <span className="ml-auto shrink-0 text-[12px] text-fg-3 tabular-nums" title={timeAgo(p.lastCommitDate!)}>
                                {ageShort(p.lastCommitDate!)}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[12.5px] text-fg-2" title={p.lastCommitMessage}>
                              {p.lastCommitMessage}
                            </p>
                            {p.lastCommitAuthor && <p className="truncate text-[12px] text-fg-3">{p.lastCommitAuthor}</p>}
                          </li>
                        ))}
                      </ul>
                    </Fragment>
                  ))}
                </div>
              )}
            </Panel>

            <Panel id="dash-info" title="Workspace" icon={Info} bodyClassName="">
              <PropertyList
                rows={[
                  {
                    label: "Location",
                    value: (
                      <span className="flex flex-wrap items-center gap-x-3">
                        <span className="font-mono text-[12.5px]">{ctx.projectsDir}</span>
                        <TextButton onClick={go("folder")}>Change</TextButton>
                      </span>
                    ),
                  },
                  { label: "Git repositories", value: `${ctx.items.filter((i) => i.project.isGitRepo).length} of ${total} folders` },
                  { label: "Last scan", value: ctx.scanning ? "Scanning…" : ctx.scannedAt ? timeAgo(ctx.scannedAt) : "—" },
                ]}
              />
            </Panel>
          </aside>
        </div>
      </PageBody>
    </>
  );
}
