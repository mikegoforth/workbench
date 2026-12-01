"use client";

import { useMemo, useState } from "react";
import { ArrowDown, CircleAlert, Code, ExternalLink, LoaderCircle, Network, PartyPopper, RefreshCw, ScrollText, ShieldCheck, SquareTerminal, TriangleAlert, Wrench } from "lucide-react";
import { nextSteps, type NextStep } from "@/lib/attention";
import { olderThan, timeAgo } from "@/lib/format";
import { openInEditor, openInTerminal } from "@/lib/openInEditor";
import { portNotes } from "@/lib/runningInsights";
import type { PortsResult, ProjectInfo } from "@/lib/types";
import type { Ctx, Item } from "./model";
import SyncButton from "./SyncButton";
import { Button, Card, CardHeader, LinkButton, TextButton } from "./ui";
import { useAppLabels } from "./usePreferences";

/** Ahead/behind older than this is fetched before it's acted on. */
const FETCH_STALE_MS = 60 * 60_000;
/** GitHub data older than this says how old it is. */
const GITHUB_STALE_MS = 15 * 60_000;
const SHOWN = 8;

/** Ports a project holds that other devices on your network can reach, per project. */
export function exposedByProject(ports: PortsResult | null, projects: Set<string>): Record<string, number[]> {
  if (!ports) return {};
  const out: Record<string, number[]> = {};
  for (const r of portNotes(ports.ports, projects).rows) {
    if (r.exposed) (out[r.project] ??= []).push(r.port);
  }
  return out;
}

/**
 * For a branch behind or diverged: whether its ahead/behind is from an old
 * fetch (the row says how old), and whether to Fetch before anything else
 * (only for one that's just behind: fresh numbers lead to Pull; a diverged
 * branch needs a rebase however fresh they are).
 */
export function syncFreshness(step: NextStep, p: ProjectInfo | undefined): { stale: boolean; fetchFirst: boolean } {
  const synced = step.reason === "behind" || step.reason === "diverged";
  const stale = synced && olderThan(p?.lastFetchedAt, FETCH_STALE_MS);
  return { stale, fetchFirst: stale && step.reason === "behind" };
}

/**
 * The top bar's Alerts panel (AlertsBell): every open issue across projects, one line each with
 * the one thing to do about it, failures first. The rest of a project is a
 * click on its name away. No title: it leads the page and the rows say what
 * it is. Titled Alerts (with View all, to the Alerts page) when it lists
 * something; untitled "all clear" when it doesn't. A row whose fix isn't a
 * click here (a diverged branch needs a rebase) has Fix, to the project's
 * Alerts card. A footer appears only for Pull all, a GitHub caveat, or more
 * rows than fit.
 */
export default function DoNext({ ctx, items, ports, flat = false }: { ctx: Ctx; items: Item[]; ports: PortsResult | null; /** Inside the top bar's Alerts panel: no card of its own. */ flat?: boolean }) {
  const apps = useAppLabels();
  const [handoffError, setHandoffError] = useState<Record<string, string>>({});
  const exposed = useMemo(() => exposedByProject(ports, new Set(ctx.items.map((i) => i.project.name))), [ports, ctx.items]);
  const steps = useMemo(() => nextSteps(items, exposed), [items, exposed]);
  // Behind and nothing else: a fast-forward each, safe to do in one go.
  const behindOnly = steps.filter((s) => s.reason === "behind").map((s) => s.project);
  const [pullingAll, setPullingAll] = useState(false);
  const pullAll = async () => {
    setPullingAll(true);
    try {
      for (const name of behindOnly) await ctx.actions.pull(name);
    } finally {
      setPullingAll(false);
    }
  };
  const projectOf = (name: string) => ctx.items.find((i) => i.project.name === name)?.project;

  const handoff = (step: NextStep, run: () => Promise<void>) =>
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
  const github = !ctx.overview
    ? "Asking GitHub…"
    : ctx.overview.githubError
      ? "GitHub unavailable: CI and reviews may be missing"
      : olderThan(ctx.overview.generatedAt, GITHUB_STALE_MS)
        ? `GitHub as of ${timeAgo(ctx.overview.generatedAt)}`
        : undefined;

  const footer = !!github || behindOnly.length > 1 || steps.length > SHOWN;
  const nogo = steps.some((s) => s.severity === "nogo");

  return (
    <Card aria-labelledby={steps.length > 0 ? "dash-next" : undefined} aria-label={steps.length > 0 ? undefined : "Alerts"} className={flat ? "rounded-none! border-0! bg-transparent!" : ""}>
      {steps.length === 0 ? (
        <AllClear />
      ) : (
        <>
        <CardHeader
          id="dash-next"
          title="Alerts"
          count={steps.length}
          countTone={nogo ? "bad" : "warn"}
          actions={<TextButton onClick={() => ctx.actions.go("attention")}>View all</TextButton>}
        />
        <ul className="divide-y divide-line">
          {steps.slice(0, SHOWN).map((step) => {
            const p = projectOf(step.project);
            const pending = ctx.pending[step.project];
            const error = ctx.errors[step.project] ?? handoffError[step.key];
            const { stale, fetchFirst } = syncFreshness(step, p);
            return (
              <li key={step.key} className="flex items-center gap-3 px-5 py-2.5">
                {step.severity === "nogo" ? (
                  <CircleAlert role="img" aria-label="Failing" size={16} className="shrink-0 fill-bad-dot text-surface" />
                ) : (
                  <TriangleAlert role="img" aria-label="Needs a look" size={16} className="shrink-0 fill-warn-dot text-surface" />
                )}
                <div className="min-w-0 flex-1">
                  {/* Phones wrap rather than clip: the label is the point of the row. */}
                  <p className="text-[13.5px] sm:truncate">
                    <TextButton size="inherit" onClick={() => ctx.actions.open(step.project)}>
                      {step.project}
                    </TextButton>
                    <span className="text-fg-2"> · {step.label}</span>
                    {stale && <span className="text-fg-3"> · {p?.lastFetchedAt ? `as of ${timeAgo(p.lastFetchedAt)}` : "never fetched"}</span>}
                  </p>
                  {error && (
                    <p role="alert" className="mt-0.5 text-[12px] font-medium text-bad">
                      {error}
                    </p>
                  )}
                </div>
                <span className="flex shrink-0 items-center">
                  {fetchFirst ? (
                    <Button size="sm" variant="ghost" icon={pending === "fetch" ? LoaderCircle : RefreshCw} spin={pending === "fetch"} disabled={!!pending} onClick={() => ctx.actions.fetch(step.project)} title="git fetch">
                      Fetch
                    </Button>
                  ) : (
                    <StepButton step={step} ctx={ctx} pending={pending} apps={apps} onHandoff={handoff} />
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        </>
      )}
      {footer && (
        <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-5 py-1.5 text-[12.5px] text-fg-3">
          {github && <span>{github}</span>}
          {steps.length > SHOWN && <span>{SHOWN} of {steps.length} shown</span>}
          {behindOnly.length > 1 && (
            <Button size="sm" variant="ghost" icon={pullingAll ? LoaderCircle : ArrowDown} spin={pullingAll} disabled={pullingAll} onClick={pullAll} title="git pull --ff-only in each, one after another" className="-mr-2 ml-auto">
              Pull all ({behindOnly.length})
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

// A friendly line for an empty list: one a day, so it doesn't change on every visit.
const CHEERS = [
  "Nothing needs you. Go build something fun.",
  "Every branch in sync, every check green. Nice.",
  "All quiet. A good moment for that side project.",
  "Inbox zero, but for code.",
  "Nothing to fix, nothing to chase. Enjoy it.",
];

function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  if (hour >= 17 && hour < 22) return "Good evening";
  return "Up late";
}

/** Do next (and Alerts) with nothing in it: a little celebration, then what was checked. */
export function AllClear() {
  const now = new Date();
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / 86_400_000);
  return (
    <div className="flex flex-col items-center px-4 py-8 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-ok-soft text-ok motion-safe:animate-cheer">
        <PartyPopper aria-hidden size={22} strokeWidth={2} />
      </span>
      <p className="mt-3 text-[15px] font-medium text-fg">{greeting(now.getHours())}, all clear!</p>
      <p className="mt-1 text-[13.5px] text-fg-2">{CHEERS[day % CHEERS.length]}</p>
      <p className="mt-2 max-w-sm text-[12px] text-fg-3">No failing CI, crashed containers, conflicts, reviews, out-of-sync branches or exposed ports.</p>
    </div>
  );
}

/** The step's one action, as a quiet (blue text) button. */
export function StepButton({
  step,
  ctx,
  pending,
  apps,
  onHandoff,
}: {
  step: NextStep;
  ctx: Ctx;
  pending: string | undefined;
  apps: { editor: string; terminal: string };
  onHandoff: (step: NextStep, run: () => Promise<void>) => void;
}) {
  // Failing CI: the Checks page has the failed runs, their logs and a re-run, so go there rather than to GitHub.
  if (step.reason === "ci") {
    return (
      <Button size="sm" variant="ghost" icon={ShieldCheck} onClick={() => ctx.actions.showCi(step.project)}>
        Checks
      </Button>
    );
  }
  const a = step.action;
  if (!a) return null;
  switch (a.kind) {
    case "pull":
      return (
        <Button size="sm" variant="ghost" icon={pending === "pull" ? LoaderCircle : ArrowDown} spin={pending === "pull"} disabled={!!pending} onClick={() => ctx.actions.pull(step.project)} title="git pull --ff-only">
          {pending === "pull" ? "Pulling" : "Pull"}
        </Button>
      );
    case "link":
      return (
        <LinkButton size="sm" variant="ghost" icon={ExternalLink} href={a.href}>
          {a.label}
        </LinkButton>
      );
    case "logs":
      return (
        <Button size="sm" variant="ghost" icon={ScrollText} onClick={() => ctx.actions.openTab(step.project, "logs")}>
          Logs
        </Button>
      );
    case "editor":
      return (
        <Button size="sm" variant="ghost" icon={Code} onClick={() => onHandoff(step, () => openInEditor(step.project, undefined, apps.editor))}>
          Open in {apps.editor}
        </Button>
      );
    case "terminal":
      return (
        <Button size="sm" variant="ghost" icon={SquareTerminal} onClick={() => onHandoff(step, () => openInTerminal(step.project, apps.terminal))}>
          {apps.terminal}
        </Button>
      );
    // A rebase isn't a one-click job here: Fix opens the project's Alerts card, where Rebase shows what it will do first.
    case "rebase":
      return (
        <Button size="sm" variant="ghost" icon={Wrench} onClick={() => ctx.actions.openTab(step.project, "alerts")} title={`Open ${step.project}'s alerts, where Rebase is`}>
          Fix
        </Button>
      );
    case "push":
      return <SyncButton project={step.project} kind={a.kind} onDone={ctx.actions.replaceProject} quiet />;
    case "ports":
      return (
        <Button size="sm" variant="ghost" icon={Network} onClick={() => ctx.actions.go("ports")}>
          See ports
        </Button>
      );
  }
}
