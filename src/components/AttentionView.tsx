"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowDownUp,
  ChevronRight,
  CirclePause,
  Container,
  EllipsisVertical,
  FolderOpen,
  GitMerge,
  GitPullRequest,
  LoaderCircle,
  Network,
  RefreshCw,
  ShieldX,
  type LucideIcon,
} from "lucide-react";
import { nextSteps, type NextStep } from "@/lib/attention";
import { olderThan, plural, timeAgo } from "@/lib/format";
import { AllClear, exposedByProject, StepButton, syncFreshness } from "./DoNext";
import { Button, Card, Menu, PageBody, ReasonBadge, TextButton } from "./ui";
import type { Ctx, Item, View } from "./model";
import { usePorts } from "./usePorts";
import { useAppLabels } from "./usePreferences";
import { alertGroups, type AlertGroup, type AlertKind } from "./alertGroups";

/** GitHub data older than this says how old it is. */
const GITHUB_STALE_MS = 15 * 60_000;

/** What each kind of alert is called, looks like, and where its own page is. */
const KIND: Record<AlertKind, { title: string; icon: LucideIcon; hint: string; page?: { view: View; label: string } }> = {
  containers: { title: "Containers failing", icon: Container, hint: "Crashed, restarting, unhealthy or out of memory. Logs shows why.", page: { view: "containers", label: "Containers" } },
  ci: { title: "CI failing", icon: ShieldX, hint: "Checks has the failed runs, their logs and Re-run failed.", page: { view: "ci", label: "Checks" } },
  conflict: { title: "Merge conflicts", icon: GitMerge, hint: "Resolve them in your editor, then commit." },
  review: { title: "Waiting on your review", icon: GitPullRequest, hint: "Pull requests where your review was asked for.", page: { view: "pulls", label: "Pull requests" } },
  sync: { title: "Out of sync with the remote", icon: ArrowDownUp, hint: "Behind: pull. Ahead: push. Both: rebase, then push." },
  network: { title: "Open to your network", icon: Network, hint: "Other devices on your network can reach these ports, not just this computer.", page: { view: "ports", label: "Ports" } },
};

/** One alert: the project and its branch, what's wrong, the one fix, and More (open, park). */
function AlertRow({ step, ctx, apps, error, onHandoff }: { step: NextStep; ctx: Ctx; apps: { editor: string; terminal: string }; error?: string; onHandoff: (step: NextStep, run: () => Promise<void>) => void }) {
  const item = ctx.items.find((i) => i.project.name === step.project);
  const p = item?.project;
  const pending = ctx.pending[step.project];
  const { stale, fetchFirst } = syncFreshness(step, p);
  // Parking covers a project's git, CI and container alerts; ports open to the network aren't part of it.
  const canPark = step.reason !== "exposed" && !!item?.state.fingerprint;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-[13.5px]">
          <TextButton size="inherit" onClick={() => ctx.actions.open(step.project)}>
            {step.project}
          </TextButton>
          {p?.branch && <span className="max-w-56 truncate font-mono text-[12px] text-fg-3">{p.branch}</span>}
        </p>
        <p className="text-[12.5px] text-fg-2">
          {step.label}
          {stale && <span className="text-fg-3"> · {p?.lastFetchedAt ? `as of ${timeAgo(p.lastFetchedAt)}` : "never fetched"}</span>}
        </p>
        {error && (
          <p role="alert" className="mt-0.5 text-[12px] font-medium text-bad">
            {error}
          </p>
        )}
      </div>
      <span className="flex shrink-0 items-center gap-1">
        {fetchFirst ? (
          <Button size="sm" variant="ghost" icon={pending === "fetch" ? LoaderCircle : RefreshCw} spin={pending === "fetch"} disabled={!!pending} onClick={() => ctx.actions.fetch(step.project)} title="git fetch, so the numbers are fresh before you pull">
            Fetch
          </Button>
        ) : (
          <StepButton step={step} ctx={ctx} pending={pending} apps={apps} onHandoff={onHandoff} />
        )}
        <Menu
          label={`More for ${step.project}`}
          icon={EllipsisVertical}
          items={[
            { label: `Open ${step.project}`, icon: FolderOpen, onSelect: () => ctx.actions.open(step.project) },
            ...(canPark
              ? [null, { label: `Park ${step.project}'s alerts`, icon: CirclePause, disabled: pending === "park", onSelect: () => ctx.actions.park(step.project, item!.state.fingerprint) }]
              : []),
          ]}
        />
      </span>
    </li>
  );
}

/** One kind of alert: its icon, name, count and a line on what to do, a bulk action or its own page, then the rows. */
function KindCard({ group, ctx, children }: { group: AlertGroup; ctx: Ctx; children: ReactNode }) {
  const meta = KIND[group.kind];
  const failing = group.severity === "nogo";
  const id = `alerts-${group.kind}`;
  // Branches that are only behind: a fast-forward each, safe to do in one go.
  const behind = group.kind === "sync" ? group.steps.filter((s) => s.reason === "behind").map((s) => s.project) : [];
  const [pullingAll, setPullingAll] = useState(false);
  const pullAll = async () => {
    setPullingAll(true);
    try {
      for (const name of behind) await ctx.actions.pull(name);
    } finally {
      setPullingAll(false);
    }
  };
  return (
    <Card aria-labelledby={id} className={failing ? "border-bad-line shadow-[inset_3px_0_0_var(--color-bad)]" : ""}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-5 py-3">
        <span className={`grid size-8 shrink-0 place-items-center rounded-full ${failing ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn"}`}>
          <meta.icon aria-hidden size={16} strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={id} className="flex items-baseline gap-2 text-[14px] font-medium text-fg">
            {meta.title}
            <span className="text-[13px] font-normal text-fg-3 tabular-nums">{group.steps.length}</span>
          </h3>
          <p className="text-[12.5px] text-fg-3">{meta.hint}</p>
        </div>
        {behind.length > 1 && (
          <Button size="sm" variant="ghost" icon={pullingAll ? LoaderCircle : ArrowDown} spin={pullingAll} disabled={pullingAll} onClick={pullAll} title="git pull --ff-only in each, one after another">
            Pull all ({behind.length})
          </Button>
        )}
        {meta.page && <TextButton onClick={() => ctx.actions.go(meta.page!.view)}>Open {meta.page.label}</TextButton>}
      </div>
      <ul aria-labelledby={id} className="divide-y divide-line">
        {children}
      </ul>
    </Card>
  );
}

/** Parked projects: what each was parked with, and Unpark. */
function ParkedList({ items, ctx }: { items: Item[]; ctx: Ctx }) {
  return (
    <Card className="text-left">
      <ul aria-label="Parked projects" className="divide-y divide-line">
        {items.map(({ project: p, state }) => (
          <li key={p.name} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-[13.5px]">
                <TextButton size="inherit" onClick={() => ctx.actions.open(p.name)}>
                  {p.name}
                </TextButton>
                {p.branch && <span className="max-w-56 truncate font-mono text-[12px] text-fg-3">{p.branch}</span>}
              </p>
              <span className="mt-1 flex flex-wrap gap-1">
                {state.reasons
                  .filter((r) => r.severity !== "note")
                  .map((r) => (
                    <ReasonBadge key={r.id} reason={r} />
                  ))}
              </span>
            </div>
            <Button size="sm" variant="ghost" disabled={ctx.pending[p.name] === "park"} onClick={() => ctx.actions.park(p.name, null)} title="Back to Alerts">
              Unpark
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Below the alerts: parked projects, folded away. */
function Parked({ items, ctx }: { items: Item[]; ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby="alerts-parked">
      <h2 id="alerts-parked" className="mb-1">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="inline-flex items-baseline gap-2 text-[15px] font-medium text-fg hover:text-brand-text">
          <ChevronRight aria-hidden size={15} className={`self-center transition-transform ${open ? "rotate-90" : ""}`} />
          Parked
          <span className="text-[13px] font-normal text-fg-3 tabular-nums">{plural(items.length, "project")}</span>
        </button>
      </h2>
      <p className="mb-2.5 pl-6 text-[12.5px] text-fg-3">Acknowledged. Each comes back as an alert when something about its issues changes.</p>
      {open && <ParkedList items={items} ctx={ctx} />}
    </section>
  );
}

/**
 * Alerts, as an inbox sorted by the kind of problem rather than by project:
 * what's failing (containers, CI, merge conflicts) first, then what's waiting
 * on you (reviews, branches out of sync, ports open to your network). Each kind
 * is one card with the fix on every row and, where it makes sense, one for all
 * of them (Pull all) or its own page. Parked projects fold away at the bottom.
 * No page header, like the Dashboard; the heading stays for screen readers.
 */
export default function AttentionView({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const apps = useAppLabels();
  const ports = usePorts();
  const [handoffError, setHandoffError] = useState<Record<string, string>>({});
  const [showParked, setShowParked] = useState(false);
  const open = useMemo(() => items.filter((i) => !i.state.parked), [items]);
  const parked = items.filter((i) => i.state.parked);
  const exposed = useMemo(() => exposedByProject(ports, new Set(ctx.items.map((i) => i.project.name))), [ports, ctx.items]);
  const steps = useMemo(() => nextSteps(open, exposed), [open, exposed]);
  const groups = alertGroups(steps);
  const failing = groups.filter((g) => g.severity === "nogo");
  const waiting = groups.filter((g) => g.severity === "hold");
  const projects = new Set(steps.map((s) => s.project)).size;

  const onHandoff = (step: NextStep, run: () => Promise<void>) =>
    run()
      .then(() =>
        setHandoffError((x) => {
          const next = { ...x };
          delete next[step.key];
          return next;
        })
      )
      .catch((e: Error) => setHandoffError((x) => ({ ...x, [step.key]: e.message })));

  // Only worth a line when CI and reviews might be missing or old.
  const github = !ctx.overview ? "Asking GitHub…" : !ctx.overview.githubError && olderThan(ctx.overview.generatedAt, GITHUB_STALE_MS) ? `GitHub as of ${timeAgo(ctx.overview.generatedAt)}` : null;

  const section = (id: string, title: string, list: AlertGroup[]) => (
    <section aria-labelledby={id}>
      <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3">
        <h2 id={id} className="text-[15px] font-medium text-fg">
          {title}
        </h2>
        <span className="text-[13px] text-fg-3 tabular-nums">{plural(list.reduce((n, g) => n + g.steps.length, 0), "alert")}</span>
      </div>
      <div className="space-y-4">
        {list.map((g) => (
          <KindCard key={g.kind} group={g} ctx={ctx}>
            {g.steps.map((s) => (
              <AlertRow key={s.key} step={s} ctx={ctx} apps={apps} error={ctx.errors[s.project] ?? handoffError[s.key]} onHandoff={onHandoff} />
            ))}
          </KindCard>
        ))}
      </div>
    </section>
  );

  // Nothing open: the all-clear sits in the middle of the page, with a quiet link to anything parked.
  if (steps.length === 0) {
    return (
      <>
        <h1 className="sr-only">Alerts</h1>
        <PageBody className="flex min-h-full flex-col items-center justify-center">
          <div className="w-full max-w-xl text-center">
            <section aria-label="All clear">
              <AllClear />
            </section>
            {ctx.overview?.githubError ? (
              <p role="alert" className="-mt-4 text-[12.5px] text-warn">
                CI and review requests unavailable: {ctx.overview.githubError}
              </p>
            ) : (
              github && <p className="-mt-4 text-[12px] text-fg-3">{github}</p>
            )}
            {parked.length > 0 && (
              <>
                <TextButton onClick={() => setShowParked((v) => !v)} aria-expanded={showParked} className="mt-3 text-[12.5px]">
                  {showParked ? "Hide parked" : `${plural(parked.length, "parked project")}`}
                </TextButton>
                {showParked && (
                  <div className="mt-4">
                    <ParkedList items={parked} ctx={ctx} />
                    <p className="mt-2 text-[12px] text-fg-3">Each comes back as an alert when something about its issues changes.</p>
                  </div>
                )}
              </>
            )}
          </div>
        </PageBody>
      </>
    );
  }

  return (
    <>
      <h1 className="sr-only">Alerts</h1>
      <PageBody>
        <div className="max-w-4xl space-y-8">
          <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12.5px] text-fg-2">
            <span className="tabular-nums">
              {plural(steps.length, "alert")} in {plural(projects, "project")}
            </span>
            {github && <span className="text-fg-3">{github}</span>}
          </p>
          {ctx.overview?.githubError && (
            <p role="alert" className="rounded-lg border border-warn-line bg-warn-soft px-5 py-3 text-[13px] text-warn">
              CI and review requests unavailable: {ctx.overview.githubError}
            </p>
          )}

          {failing.length > 0 && section("alerts-failing", "Failing", failing)}
          {waiting.length > 0 && section("alerts-waiting", "Needs a look", waiting)}

          {parked.length > 0 && <Parked items={parked} ctx={ctx} />}
        </div>
      </PageBody>
    </>
  );
}
