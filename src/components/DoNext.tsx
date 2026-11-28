"use client";

import { useMemo, useState } from "react";
import { ArrowDown, CircleAlert, CircleCheck, Code, ExternalLink, LoaderCircle, Network, RefreshCw, ScrollText, ShieldCheck, SquareTerminal, TriangleAlert } from "lucide-react";
import { nextSteps, type NextStep } from "@/lib/attention";
import { olderThan, timeAgo } from "@/lib/format";
import { openInEditor, openInTerminal } from "@/lib/openInEditor";
import { portNotes } from "@/lib/runningInsights";
import type { PortsResult } from "@/lib/types";
import type { Ctx, Item } from "./model";
import SyncButton from "./SyncButton";
import { Button, EmptyState, LinkButton, Panel, TextButton } from "./ui";
import { useAppLabels } from "./usePreferences";

/** Ahead/behind older than this is fetched before it's acted on. */
const FETCH_STALE_MS = 60 * 60_000;
/** GitHub data older than this says how old it is. */
const GITHUB_STALE_MS = 15 * 60_000;
const SHOWN = 8;

/**
 * The Dashboard's list: every open issue across projects, one line each with
 * the one thing to do about it, failures first. The rest of a project is a
 * click on its name away.
 */
export default function DoNext({ ctx, items, ports }: { ctx: Ctx; items: Item[]; ports: PortsResult | null }) {
  const apps = useAppLabels();
  const [handoffError, setHandoffError] = useState<Record<string, string>>({});
  const exposed = useMemo(() => {
    if (!ports) return {};
    const out: Record<string, number[]> = {};
    for (const r of portNotes(ports.ports, new Set(ctx.items.map((i) => i.project.name))).rows) {
      if (r.exposed) (out[r.project] ??= []).push(r.port);
    }
    return out;
  }, [ports, ctx.items]);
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

  return (
    <Panel
      id="dash-next"
      title="Do next"
      description={github}
      actions={
        behindOnly.length > 1 ? (
          <Button size="sm" variant="ghost" icon={pullingAll ? LoaderCircle : ArrowDown} spin={pullingAll} disabled={pullingAll} onClick={pullAll} title="git pull --ff-only in each, one after another">
            Pull all ({behindOnly.length})
          </Button>
        ) : undefined
      }
      bodyClassName=""
    >
      {steps.length === 0 ? (
        <EmptyState icon={CircleCheck} title="Nothing needs you">
          No failing CI, crashed containers, conflicts, reviews, out-of-sync branches or exposed ports.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {steps.slice(0, SHOWN).map((step) => {
            const p = projectOf(step.project);
            const pending = ctx.pending[step.project];
            const error = ctx.errors[step.project] ?? handoffError[step.key];
            const synced = step.reason === "behind" || step.reason === "diverged";
            // Out of date: fetch first; the row then offers Pull or Rebase on fresh numbers.
            const stale = synced && olderThan(p?.lastFetchedAt, FETCH_STALE_MS);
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
                  {stale ? (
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
          {steps.length > SHOWN && (
            <li className="px-5 py-2.5">
              <TextButton onClick={() => ctx.actions.go("attention")}>{steps.length - SHOWN} more in Needs attention</TextButton>
            </li>
          )}
        </ul>
      )}
    </Panel>
  );
}

/** The step's one action, as a quiet (blue text) button. */
function StepButton({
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
  // Failing CI: the CI page has the failed runs, their logs and a re-run, so go there rather than to GitHub.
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
    case "rebase":
    case "push":
      return <SyncButton project={step.project} kind={a.kind} onDone={ctx.actions.replaceProject} quiet />;
    case "ports":
      return (
        <Button size="sm" variant="ghost" icon={Network} onClick={() => ctx.actions.go("servers")}>
          See ports
        </Button>
      );
  }
}
