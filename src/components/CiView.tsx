"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CircleAlert, CircleCheck, CircleDashed, CircleX, Code, ExternalLink, LoaderCircle, RotateCcw, ScrollText } from "lucide-react";
import { ageShort, timeAgo } from "@/lib/format";
import { openInEditor } from "@/lib/openInEditor";
import type { CiCheck, CiErrorReason, CiLog, CiStatus, CiTarget } from "@/lib/types";
import type { Ctx } from "./model";
import { Button, Card, EmptyState, PageBody, Panel, TextButton } from "./ui";
import { useAppLabels } from "./usePreferences";

/** While anything is running, how often to ask GitHub again. */
const RUNNING_POLL_MS = 30_000;
/** GitHub only re-runs a workflow within 30 days of its first run. */
const RERUN_WINDOW_MS = 30 * 24 * 60 * 60_000;
/** After a re-run starts, when to look again (its checks show as running by then). */
const AFTER_RERUN_MS = 4_000;

// ---- Loading (Dashboard owns the state, so the sidebar can count failures) ----

export interface CiState {
  data: CiStatus | null;
  error: { message: string; reason: CiErrorReason } | null;
  loading: boolean;
}

class LoadError extends Error {
  constructor(
    message: string,
    public reason: CiErrorReason
  ) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new LoadError(body?.error ?? `Request failed (${res.status})`, body?.reason ?? "failed");
  return body as T;
}

export const loadCi = (fresh: boolean) => request<CiStatus>(`/api/ci${fresh ? "?fresh=1" : ""}`);

export const ciErrorOf = (e: unknown): NonNullable<CiState["error"]> => ({
  message: (e as Error).message,
  reason: e instanceof LoadError ? e.reason : "failed",
});

export const isFailing = (t: CiTarget) => t.state === "FAILURE" || t.state === "ERROR";
export const isRunning = (t: CiTarget) => t.state === "PENDING" || t.state === "EXPECTED";

/** The rows to show: your PRs, and the branches of projects that aren't hidden. */
export function shownTargets(data: CiStatus, hidden: Set<string>): CiTarget[] {
  return data.targets.filter((t) => !(t.kind === "branch" && t.project && hidden.has(t.project)));
}

const newestFirst = (a: CiTarget, b: CiTarget) => Date.parse(b.committedAt) - Date.parse(a.committedAt);

const HINT: Partial<Record<CiErrorReason, string>> = {
  missing: "Install the GitHub CLI (gh), then rescan.",
  "signed-out": "Run `gh auth login` in a terminal, then rescan.",
  "rate-limited": "Workbench will try again on its next check.",
};

// ---- The page ----

/**
 * CI across your GitHub repos: each project's checked-out branch, its default
 * branch, and your open pull requests. Only what isn't passing is listed:
 * failing first, with each failed run's log and a re-run, then what's still
 * running. Rechecks every 30 seconds while anything runs.
 */
export default function CiView({
  ctx,
  ci,
  focus,
  onFocusShown,
  onRefresh,
}: {
  ctx: Ctx;
  ci: CiState;
  /** A project to scroll to and mark (from the Dashboard's Checks). */
  focus: string | null;
  onFocusShown: () => void;
  onRefresh: (fresh: boolean) => void;
}) {
  const hidden = useMemo(() => new Set(ctx.items.filter((i) => i.project.hidden).map((i) => i.project.name)), [ctx.items]);
  const targets = useMemo(() => (ci.data ? shownTargets(ci.data, hidden) : []), [ci.data, hidden]);
  const failing = targets.filter(isFailing).sort(newestFirst);
  const running = targets.filter(isRunning).sort(newestFirst);
  const passing = targets.filter((t) => t.state === "SUCCESS").length;
  const without = targets.filter((t) => t.state === null).length;

  // Callbacks change every render; the timers below read the latest through refs.
  const refresh = useRef(onRefresh);
  const focusShown = useRef(onFocusShown);
  useEffect(() => {
    refresh.current = onRefresh;
    focusShown.current = onFocusShown;
  });

  const anyRunning = running.length > 0;
  useEffect(() => {
    if (!anyRunning) return;
    const timer = setInterval(() => {
      if (!document.hidden) refresh.current(true);
    }, RUNNING_POLL_MS);
    return () => clearInterval(timer);
  }, [anyRunning]);

  // Arriving from the Dashboard: bring that project's row into view, marked for a moment.
  const loaded = !!ci.data;
  useEffect(() => {
    if (!focus || !loaded) return;
    document.querySelector(`[data-ci-project="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: "center" });
    const timer = setTimeout(() => focusShown.current(), 2500);
    return () => clearTimeout(timer);
  }, [focus, loaded]);

  const row = (t: CiTarget) => <TargetRow key={t.key} t={t} ctx={ctx} marked={!!focus && t.project === focus} onChanged={() => refresh.current(true)} />;

  return (
    <>
      {/* No page header: what's failing leads. The heading stays for screen readers. */}
      <h1 className="sr-only">Checks</h1>
      <PageBody>
        <div className="flex max-w-4xl flex-col gap-6">
          {ci.error && ci.data && (
            <p role="alert" className="text-[13px] text-bad">
              Couldn&apos;t refresh: {ci.error.message}
            </p>
          )}

          {!ci.data ? (
            <Card>
              {ci.loading ? (
                <EmptyState icon={LoaderCircle} title="Asking GitHub…" />
              ) : (
                <EmptyState icon={CircleAlert} title={ci.error?.message ?? "Couldn't load CI"}>
                  {ci.error && HINT[ci.error.reason]}
                </EmptyState>
              )}
            </Card>
          ) : (
            <>
              {failing.length > 0 && (
                <Panel id="ci-failing" title="Failing" bodyClassName="">
                  <ul className="divide-y divide-line">{failing.map(row)}</ul>
                </Panel>
              )}
              {running.length > 0 && (
                <Panel id="ci-running" title="Running" bodyClassName="">
                  <ul className="divide-y divide-line">{running.map(row)}</ul>
                </Panel>
              )}
              {failing.length === 0 && running.length === 0 && (
                <Card>
                  <EmptyState icon={CircleCheck} title="All green">
                    Every branch and pull request here that has CI is passing.
                  </EmptyState>
                </Card>
              )}
              <p className="text-[12.5px] text-fg-3">
                {passing} passing
                {without > 0 && ` · ${without} without CI`} · GitHub as of {timeAgo(ci.data.fetchedAt)}
              </p>
              {ci.data.warning && <p className="text-[12.5px] text-warn">{ci.data.warning}</p>}
            </>
          )}
        </div>
      </PageBody>
    </>
  );
}

// ---- One commit ----

function StateIcon({ t }: { t: CiTarget }) {
  return isFailing(t) ? (
    <CircleAlert role="img" aria-label="Failing" size={16} className="mt-0.5 shrink-0 fill-bad-dot text-surface" />
  ) : (
    <CircleDashed role="img" aria-label="Running" size={16} className="mt-0.5 shrink-0 text-warn" />
  );
}

const CHIP = "rounded-full bg-subtle px-2 py-px font-mono text-[11.5px] text-fg-2";

/** Which commit this is: the branch, and the PR when there is one; plus "default branch" or "checked out" where that tells two rows of a project apart. */
function RefLabel({ t }: { t: CiTarget }) {
  return (
    <>
      <span className={CHIP}>{t.branch}</span>
      {t.pr && (
        <a href={t.pr.url} target="_blank" rel="noopener noreferrer" className="text-[12.5px] text-brand-text hover:underline">
          PR #{t.pr.number}
        </a>
      )}
      {t.kind === "branch" && t.isDefault && !t.checkedOut && <span className="text-[12px] text-fg-3">default branch</span>}
      {t.kind === "branch" && t.checkedOut && !t.isDefault && <span className="text-[12px] text-fg-3">checked out</span>}
    </>
  );
}

/** Failing Actions checks grouped by run: a run's failed jobs share one log and re-run together. */
function byRun(checks: CiCheck[]) {
  const runs = new Map<number, { run: NonNullable<CiCheck["run"]>; checks: CiCheck[] }>();
  for (const c of checks) {
    if (!c.run) continue;
    const r = runs.get(c.run.id) ?? { run: c.run, checks: [] };
    r.checks.push(c);
    runs.set(c.run.id, r);
  }
  return [...runs.values()];
}

function TargetRow({ t, ctx, marked, onChanged }: { t: CiTarget; ctx: Ctx; marked: boolean; onChanged: () => void }) {
  const apps = useAppLabels();
  const [editorError, setEditorError] = useState<string | null>(null);
  const failed = t.checks.filter((c) => c.state === "failing");
  const pending = t.checks.filter((c) => c.state === "pending");
  const runs = byRun(failed);
  const others = failed.filter((c) => !c.run);
  const title = t.kind === "pr" && t.pr ? t.pr.title : t.title;
  const link = t.kind === "pr" && t.pr ? t.pr.url : t.url;

  return (
    <li data-ci-project={t.project ?? undefined} className={`px-5 py-3 transition-colors last:rounded-b-lg ${marked ? "bg-brand-soft" : ""}`}>
      <div className="flex items-start gap-3">
        <StateIcon t={t} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13.5px]">
            {t.project ? (
              <TextButton size="inherit" onClick={() => ctx.actions.open(t.project!)}>
                {t.project}
              </TextButton>
            ) : (
              <a href={`https://github.com/${t.repo}`} target="_blank" rel="noopener noreferrer" className="font-medium text-fg hover:underline" title="Not cloned in your projects folder">
                {t.repo}
              </a>
            )}
            <RefLabel t={t} />
          </p>
          <p className="mt-0.5 truncate text-[12.5px] text-fg-2">
            <a href={link} target="_blank" rel="noopener noreferrer" className="hover:underline" title={title}>
              {title}
            </a>
            <span className="text-fg-3"> · {ageShort(t.committedAt)}</span>
          </p>
        </div>
        {t.project && (
          <Button
            size="sm"
            variant="ghost"
            icon={Code}
            onClick={() =>
              openInEditor(t.project!, undefined, apps.editor)
                .then(() => setEditorError(null))
                .catch((e: Error) => setEditorError(e.message))
            }
          >
            {apps.editor}
          </Button>
        )}
      </div>
      {editorError && (
        <p role="alert" className="mt-1 pl-7 text-[12px] font-medium text-bad">
          {editorError}
        </p>
      )}

      {(runs.length > 0 || others.length > 0 || pending.length > 0) && (
        <ul className="mt-2 space-y-1.5 pl-7">
          {runs.map((r) => (
            <RunLine key={r.run.id} repo={t.repo} run={r.run} checks={r.checks} onChanged={onChanged} />
          ))}
          {others.map((c) => (
            <li key={c.name} className="flex items-center gap-2 text-[13px]">
              <CircleX aria-hidden size={14} className="shrink-0 text-bad" />
              <CheckLink check={c} />
            </li>
          ))}
          {pending.length > 0 && (
            <li className="flex items-center gap-2 text-[13px] text-fg-2">
              <CircleDashed aria-hidden size={14} className="shrink-0 text-warn" />
              <span className="min-w-0">
                Running{" "}
                {pending.map((c, i) => (
                  <span key={c.name}>
                    {i > 0 && ", "}
                    <CheckLink check={c} />
                  </span>
                ))}
                <span className="text-fg-3">
                  {" "}
                  · {pending.length} of {t.total} checks
                </span>
              </span>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

function CheckLink({ check }: { check: CiCheck }) {
  return check.url ? (
    <a href={check.url} target="_blank" rel="noopener noreferrer" className="text-fg hover:underline">
      {check.name}
    </a>
  ) : (
    <span className="text-fg">{check.name}</span>
  );
}

// ---- One failed Actions run: its log, and re-running it ----

function RunLine({ repo, run, checks, onChanged }: { repo: string; run: NonNullable<CiCheck["run"]>; checks: CiCheck[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [log, setLog] = useState<{ data: CiLog | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: false });
  const [rerun, setRerun] = useState<{ busy: boolean; message: string | null; failed: boolean }>({ busy: false, message: null, failed: false });
  // Date.now() at render is fine here: the 30-day window doesn't move while the page is open.
  // eslint-disable-next-line react-hooks/purity
  const tooOld = Date.now() - Date.parse(run.createdAt) > RERUN_WINDOW_MS;
  const query = `repo=${encodeURIComponent(repo)}&run=${run.id}`;

  const toggleLog = () => {
    setOpen((o) => !o);
    if (log.data || log.loading) return;
    setLog({ data: null, error: null, loading: true });
    request<CiLog>(`/api/ci/log?${query}`)
      .then((data) => setLog({ data, error: null, loading: false }))
      .catch((e: Error) => setLog({ data: null, error: e.message, loading: false }));
  };

  const startRerun = () => {
    setRerun({ busy: true, message: null, failed: false });
    request("/api/ci", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "rerun", repo, run: run.id }) })
      .then(() => {
        setRerun({ busy: false, message: "Re-run started on GitHub.", failed: false });
        setTimeout(onChanged, AFTER_RERUN_MS);
      })
      .catch((e: Error) => setRerun({ busy: false, message: e.message, failed: true }));
  };

  return (
    <li>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
        <CircleX aria-hidden size={14} className="shrink-0 text-bad" />
        <span className="min-w-0 flex-1">
          <span className="font-medium text-fg">{run.workflow}</span>
          <span className="text-fg-3"> · </span>
          {checks.map((c, i) => (
            <span key={c.name}>
              {i > 0 && ", "}
              <CheckLink check={c} />
            </span>
          ))}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <Button size="sm" variant="ghost" icon={ScrollText} onClick={toggleLog} aria-expanded={open}>
            {open ? "Hide log" : "Log"}
          </Button>
          {tooOld ? (
            <span className="px-2 text-[12px] text-fg-3">Too old to re-run</span>
          ) : (
            <Button size="sm" variant="ghost" icon={rerun.busy ? LoaderCircle : RotateCcw} spin={rerun.busy} disabled={rerun.busy} onClick={startRerun} title="Re-run only the failed jobs, on GitHub">
              Re-run failed
            </Button>
          )}
        </span>
      </div>
      {rerun.message && <p className={`mt-0.5 pl-5.5 text-[12px] ${rerun.failed ? "font-medium text-bad" : "text-fg-2"}`}>{rerun.message}</p>}
      {open && <LogBox log={log} runUrl={run.url} />}
    </li>
  );
}

function LogBox({ log, runUrl }: { log: { data: CiLog | null; error: string | null; loading: boolean }; runUrl: string }) {
  return (
    <div className="mt-2 overflow-hidden rounded-md border border-line">
      {log.loading ? (
        <p className="px-3 py-2 text-[12.5px] text-fg-3">Getting the log from GitHub…</p>
      ) : log.error ? (
        <p className="px-3 py-2 text-[12.5px] text-fg-2">{log.error}</p>
      ) : log.data && log.data.groups.length === 0 ? (
        <p className="px-3 py-2 text-[12.5px] text-fg-2">GitHub returned no failed steps for this run.</p>
      ) : (
        <div className="max-h-96 overflow-auto bg-term font-mono text-[12px] leading-relaxed text-term-fg">
          {log.data?.groups.map((g, i) => (
            <section key={i}>
              {(g.job || g.step) && (
                <p className="sticky top-0 bg-term px-3 pt-2 pb-1 text-term-fg/60">
                  {[g.job, g.step].filter(Boolean).join(" › ")}
                  {g.omitted > 0 && ` · ${g.omitted} earlier lines not shown`}
                </p>
              )}
              <pre className="px-3 pb-2 break-all whitespace-pre-wrap">{g.lines.join("\n")}</pre>
            </section>
          ))}
        </div>
      )}
      <p className="border-t border-line px-3 py-1.5">
        <a href={runUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-text hover:underline">
          Open the run on GitHub
          <ExternalLink aria-hidden size={12} />
        </a>
      </p>
    </div>
  );
}
