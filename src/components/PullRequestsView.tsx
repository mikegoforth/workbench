"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  ChevronRight,
  Circle,
  CircleCheck,
  CircleSlash,
  CircleX,
  ExternalLink,
  Eye,
  FolderGit2,
  GitMerge,
  GitPullRequest,
  Hourglass,
  LoaderCircle,
  PencilLine,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { SearchField } from "@heroui/react";
import { plural, timeAgo } from "@/lib/format";
import { prInbox, STEPS, type InboxRow, type PrStep } from "@/lib/prInbox";
import { localProject, matchesFilter, projectsByRepo } from "@/lib/pullRequestRows";
import type { CheckState, PullRequests, PullRequestsErrorReason } from "@/lib/types";
import { Button, Card, EmptyState, LinkButton, PageBody, TextButton } from "./ui";
import type { Ctx } from "./model";

export interface PullRequestsState {
  data: PullRequests | null;
  error: { message: string; reason: PullRequestsErrorReason } | null;
  loading: boolean;
}

class LoadError extends Error {
  constructor(
    message: string,
    public reason: PullRequestsErrorReason
  ) {
    super(message);
  }
}

/** GET /api/pull-requests; a failure keeps its reason (not installed, signed out, rate limited) for the page. */
export async function loadPullRequests(fresh: boolean): Promise<PullRequests> {
  const res = await fetch(`/api/pull-requests${fresh ? "?fresh=1" : ""}`);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new LoadError(body?.error ?? `Request failed (${res.status})`, body?.reason ?? "failed");
  return body as PullRequests;
}

export const loadErrorOf = (e: unknown): NonNullable<PullRequestsState["error"]> => ({
  message: (e as Error).message,
  reason: e instanceof LoadError ? e.reason : "failed",
});

/** Search shows once the inbox is long enough to need it. */
const SEARCH_FROM = 6;

type Tone = "warn" | "bad" | "ok" | "neutral";

/**
 * What each step is called, looks like and says, and its line when it's empty.
 * Waiting and Drafts start folded (nothing for you to do there).
 */
const STEP: Record<PrStep, { title: string; icon: LucideIcon; tone: Tone; hint: string; empty: string; folded?: boolean }> = {
  review: { title: "Review", icon: Eye, tone: "warn", hint: "Asked of you or a team you're on, or assigned to you.", empty: "No reviews asked of you." },
  fix: { title: "Fix", icon: Wrench, tone: "bad", hint: "Yours, with failing checks or changes requested.", empty: "None of yours need fixing." },
  merge: { title: "Ready to merge", icon: GitMerge, tone: "ok", hint: "Yours, approved (or needing no review), with checks passing.", empty: "None of yours are ready to merge." },
  waiting: { title: "Waiting", icon: Hourglass, tone: "neutral", hint: "Yours, waiting on reviewers or on checks still running.", empty: "None of yours are waiting.", folded: true },
  draft: { title: "Drafts", icon: PencilLine, tone: "neutral", hint: "Yours, not ready for review yet.", empty: "No drafts.", folded: true },
};
const RING: Record<Tone, string> = { warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", ok: "bg-ok-soft text-ok", neutral: "bg-hover text-fg-3" };

/** Each search on GitHub, for when it has more than one page of them. */
const ON_GITHUB = {
  review: { url: "https://github.com/pulls/review-requested", what: "waiting on your review" },
  authored: { url: "https://github.com/pulls", what: "of yours" },
  assigned: { url: "https://github.com/pulls/assigned", what: "assigned to you" },
} as const;

/** The PR's checks as one small glyph, with its words for screen readers. */
function ChecksGlyph({ state }: { state: CheckState | null }) {
  const [Icon, tone, word] =
    state === "SUCCESS"
      ? [CircleCheck, "text-ok", "Checks passing"]
      : state === "FAILURE" || state === "ERROR"
        ? [CircleX, "text-bad", "Checks failing"]
        : state === "PENDING" || state === "EXPECTED"
          ? [LoaderCircle, "text-warn", "Checks running"]
          : [Circle, "text-fg-3", "No checks"];
  return <Icon role="img" aria-label={word} size={16} strokeWidth={2.25} className={`mt-0.5 shrink-0 ${tone}`} />;
}

/** One PR: checks, title (to GitHub), why it's here, repo and number, who and when, its local project, and the one thing to do. */
function PrRow({ row, viewer, project, ctx }: { row: InboxRow; viewer: string; project: string | null; ctx: Ctx }) {
  const { pr, step, why } = row;
  const checksFailing = pr.checks === "FAILURE" || pr.checks === "ERROR";
  let action: ReactNode = null;
  if (step === "review")
    action = (
      <LinkButton size="sm" variant="ghost" icon={Eye} href={`${pr.url}/files`}>
        Review
      </LinkButton>
    );
  else if (step === "fix")
    action =
      checksFailing && project ? (
        // The Checks page has the failed runs, their logs and Re-run failed.
        <Button size="sm" variant="ghost" icon={ShieldCheck} onClick={() => ctx.actions.showCi(project)}>
          Checks
        </Button>
      ) : (
        <LinkButton size="sm" variant="ghost" icon={ExternalLink} href={checksFailing ? `${pr.url}/checks` : pr.url}>
          {checksFailing ? "Checks" : "See review"}
        </LinkButton>
      );
  else if (step === "merge")
    action = (
      <LinkButton size="sm" variant="ghost" icon={GitMerge} href={pr.url}>
        Merge
      </LinkButton>
    );

  return (
    <li className="flex items-start gap-3 px-5 py-2.5">
      <ChecksGlyph state={pr.checks} />
      <div className="min-w-0 flex-1">
        <a href={pr.url} target="_blank" rel="noopener noreferrer" className="text-[13.5px] font-medium wrap-break-word text-fg hover:text-brand-text hover:underline">
          {pr.title}
        </a>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-fg-3">
          <span className="text-fg-2">{why}</span>
          <span aria-hidden>·</span>
          <span className="font-mono">
            {pr.repo} #{pr.number}
          </span>
          {pr.author && pr.author !== viewer && <span>by {pr.author}</span>}
          <span title={new Date(pr.updatedAt).toLocaleString()}>{timeAgo(pr.updatedAt)}</span>
          {project && (
            <TextButton size="inherit" onClick={() => ctx.actions.open(project)} title={`Open ${project} in Workbench`} className="gap-1">
              <FolderGit2 aria-hidden size={13} strokeWidth={2.25} />
              {project}
            </TextButton>
          )}
        </p>
      </div>
      {action && <span className="-my-0.5 shrink-0">{action}</span>}
    </li>
  );
}

/**
 * One step: its icon, name, count and a line on what it means, then its PRs;
 * Waiting and Drafts fold. Always shown, so the page keeps its shape: an empty
 * step is grey, with one quiet line (folding ones just their header).
 */
function StepCard({ step, children, count }: { step: PrStep; count: number; children: ReactNode }) {
  const meta = STEP[step];
  const [open, setOpen] = useState(!meta.folded);
  const id = `prs-${step}`;
  const tone = count > 0 ? meta.tone : "neutral";
  const head = (
    <>
      <span className={`grid size-8 shrink-0 place-items-center rounded-full ${RING[tone]}`}>
        <meta.icon aria-hidden size={16} strokeWidth={2} />
      </span>
      <span className="min-w-0 flex-1">
        <span id={id} className="flex items-baseline gap-2 text-[14px] font-medium text-fg">
          {meta.title}
          <span className="text-[13px] font-normal text-fg-3 tabular-nums">{count}</span>
        </span>
        <span className="block text-[12.5px] text-fg-3">{meta.hint}</span>
      </span>
    </>
  );
  return (
    <Card aria-labelledby={id} className={tone === "bad" ? "border-bad-line shadow-[inset_3px_0_0_var(--color-bad)]" : ""}>
      {count === 0 ? (
        <>
          <h2 className={`flex items-center gap-3 px-5 py-3 ${meta.folded ? "" : "border-b border-line"}`}>{head}</h2>
          {!meta.folded && <p className="px-5 py-3 text-[13px] text-fg-3">{meta.empty}</p>}
        </>
      ) : meta.folded ? (
        <h2>
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={`flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-hover ${open ? "border-b border-line" : ""}`}>
            {head}
            <ChevronRight aria-hidden size={16} className={`shrink-0 text-fg-3 transition-transform ${open ? "rotate-90" : ""}`} />
          </button>
        </h2>
      ) : (
        <h2 className="flex items-center gap-3 border-b border-line px-5 py-3">{head}</h2>
      )}
      {count > 0 && open && <ul className="divide-y divide-line">{children}</ul>}
    </Card>
  );
}

/** Why there's nothing to show: gh missing, signed out, rate limited, or another failure, each with its fix. */
function Unavailable({ error, loading, onRetry }: { error: NonNullable<PullRequestsState["error"]>; loading: boolean; onRetry: () => void }) {
  const copy: Record<PullRequestsErrorReason, { title: string; body: ReactNode }> = {
    missing: {
      title: "GitHub CLI (gh) isn't installed",
      body: "Without it there's no CI status, pull requests or review requests. Install it, run gh auth login in a terminal, then check again.",
    },
    "signed-out": {
      title: "GitHub CLI isn't signed in",
      body: (
        <>
          Run <code className="font-mono text-fg-2">gh auth login</code> in a terminal, then check again.
        </>
      ),
    },
    "rate-limited": { title: "GitHub's rate limit is used up", body: "Try again in a few minutes." },
    failed: { title: "Couldn't load pull requests", body: error.message },
  };
  const { title, body } = copy[error.reason];
  return (
    <Card>
      <EmptyState icon={error.reason === "failed" || error.reason === "rate-limited" ? TriangleAlert : CircleSlash} title={title}>
        <p>{body}</p>
        <span className="mt-4 flex flex-wrap justify-center gap-2">
          {error.reason === "missing" && (
            <LinkButton size="sm" icon={ExternalLink} href="https://cli.github.com/">
              Get GitHub CLI
            </LinkButton>
          )}
          <Button size="sm" icon={RefreshCw} spin={loading} disabled={loading} onClick={onRetry}>
            Check again
          </Button>
        </span>
      </EmptyState>
    </Card>
  );
}

/**
 * Pull requests, as an inbox sorted by what's next rather than by how each
 * involves you: Review (asked of you), Fix (yours with failing checks or
 * changes requested), Ready to merge, then Waiting and Drafts, folded. Each
 * row has its one action. Every step shows, empty or not, so the page keeps
 * its shape. Every open pull request across GitHub that involves your gh
 * login; no page header.
 */
export default function PullRequestsView({ ctx, prs, onRefresh }: { ctx: Ctx; prs: PullRequestsState; onRefresh: () => void }) {
  const [query, setQuery] = useState("");
  const { data, error, loading } = prs;

  const byRepo = useMemo(() => projectsByRepo(ctx.items.map((i) => i.project)), [ctx.items]);
  const groups = useMemo(() => (data ? prInbox(data) : []), [data]);
  const total = groups.reduce((n, g) => n + g.rows.length, 0);
  // Every step, empty or not, so the page keeps its shape; a search leaves only the steps with matches.
  const searching = query.trim() !== "";
  const shown = STEPS.map((step) => ({ step, rows: (groups.find((g) => g.step === step)?.rows ?? []).filter((r) => matchesFilter(r.pr, query, localProject(byRepo, r.pr))) })).filter(
    (g) => !searching || g.rows.length > 0
  );
  const truncated = data ? (["review", "authored", "assigned"] as const).filter((k) => data[k].truncated) : [];

  const github = (
    <LinkButton size="sm" variant="ghost" icon={ExternalLink} href="https://github.com/pulls">
      Open on GitHub
    </LinkButton>
  );
  const asOf = data && (
    <>
      as <span className="font-medium text-fg-2">{data.viewer}</span> · updated {timeAgo(data.fetchedAt)}
    </>
  );
  const banners = (
    <>
      {data && error && (
        <p role="alert" className="rounded-lg border border-warn-line bg-warn-soft px-5 py-3 text-[13px] text-warn">
          Couldn&apos;t refresh: {error.message}. Showing what GitHub said {timeAgo(data.fetchedAt)}.
        </p>
      )}
      {data?.warning && <p className="rounded-lg border border-warn-line bg-warn-soft px-5 py-3 text-[13px] text-warn">{data.warning}</p>}
    </>
  );

  return (
    <>
      <h1 className="sr-only">Pull requests</h1>
      <PageBody>
        <div className="max-w-4xl space-y-6">
          {data && (
            <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <p className="text-[12.5px] text-fg-2 tabular-nums">
                {plural(total, "open pull request")} <span className="text-fg-3">{asOf}</span>
              </p>
              {/* Phones: search takes the row, Open on GitHub wraps under it if it must. */}
              <span className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                {total >= SEARCH_FROM && (
                  <span className="relative min-w-0 flex-1 sm:flex-none">
                    <SearchField aria-label="Search pull requests" value={query} onChange={setQuery} variant="secondary" className="w-full sm:w-60">
                      <SearchField.Group>
                        <SearchField.SearchIcon />
                        <SearchField.Input placeholder="Title, repo, #number, author" className="pr-7" />
                      </SearchField.Group>
                    </SearchField>
                    {query && (
                      <button
                        type="button"
                        aria-label="Clear search"
                        title="Clear search"
                        onClick={() => setQuery("")}
                        className="absolute top-1/2 right-1.5 z-10 grid size-5 -translate-y-1/2 place-items-center rounded-full text-fg-3 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-brand"
                      >
                        <X aria-hidden size={13} strokeWidth={2.25} />
                      </button>
                    )}
                  </span>
                )}
                {github}
              </span>
            </div>
          )}
          {banners}

          {!data && error ? (
            <Unavailable error={error} loading={loading} onRetry={onRefresh} />
          ) : !data ? (
            <Card>
              <p className="flex items-center justify-center gap-2.5 px-5 py-10 text-[13.5px] text-fg-2">
                <LoaderCircle aria-hidden size={18} className="animate-spin text-brand" />
                Asking GitHub…
              </p>
            </Card>
          ) : shown.length === 0 ? (
            <Card>
              <EmptyState icon={GitPullRequest} title="No pull requests match">
                Clear the search to see all {total}.
              </EmptyState>
            </Card>
          ) : (
            shown.map((g) => (
              <StepCard key={g.step} step={g.step} count={g.rows.length}>
                {g.rows.map((r) => (
                  <PrRow key={r.pr.url} row={r} viewer={data.viewer} project={localProject(byRepo, r.pr)} ctx={ctx} />
                ))}
              </StepCard>
            ))
          )}

          {truncated.length > 0 && (
            <p className="text-[12.5px] text-fg-3">
              GitHub has more than a page of some of these; these are the most recently updated.{" "}
              {truncated.map((k, i) => (
                <span key={k}>
                  {i > 0 && " · "}
                  <a href={ON_GITHUB[k].url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-text hover:underline">
                    All {data![k].total} {ON_GITHUB[k].what}
                  </a>
                </span>
              ))}
            </p>
          )}
        </div>
      </PageBody>
    </>
  );
}
