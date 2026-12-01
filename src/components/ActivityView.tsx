"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FolderGit2, GitCommitHorizontal, History, LoaderCircle, UserRound } from "lucide-react";
import type { WorkEntry, WorkLog } from "@/lib/types";
import { Button, Card, Chip, EmptyState, FilterBar, Menu, PageBody, TextButton } from "./ui";
import type { Ctx } from "./model";
import { useRefresh } from "./useRefresh";
import { activityAuthors, feedDays, matchesEntry, type FeedDay, type FeedProject } from "./activityFeed";

/** Days read at a time; "Show 30 more days" reads further back, up to the server's year. */
const STEP = 30;
const MAX_DAYS = 366;
const POLL_MS = 5 * 60_000;
/** Commits shown per project per day before "Show N more". */
const SHOWN = 5;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

async function fetchLog(days: number, fresh: boolean): Promise<WorkLog> {
  const res = await fetch(`/api/work?days=${days}&everyone=1${fresh ? "&fresh=1" : ""}`);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error((body as { error?: string } | null)?.error ?? `Request failed (${res.status})`);
  return body as WorkLog;
}

/** One commit: time, message, who (when it isn't you and the card has more than one author), and its hash. Opens the project's History. */
function CommitLine({ c, showBranch, showAuthor, onOpen }: { c: WorkEntry; showBranch: boolean; showAuthor: boolean; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        title={`${c.hash} · ${new Date(c.at).toLocaleString()} · open in History`}
        className="flex w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
      >
        <time dateTime={c.at} className="w-16 shrink-0 text-[12px] text-fg-3 tabular-nums">
          {timeOf(c.at)}
        </time>
        <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{c.subject}</span>
        {showBranch && c.branch && <span className="hidden max-w-40 shrink-0 truncate font-mono text-[12px] text-fg-3 md:inline">{c.branch}</span>}
        {showAuthor && !c.mine && c.author && (
          <span className="hidden max-w-40 shrink-0 items-center gap-1 truncate text-[12px] text-fg-2 sm:inline-flex">
            <UserRound aria-hidden size={12} className="shrink-0 text-fg-3" />
            {c.author}
          </span>
        )}
        <span className="hidden shrink-0 font-mono text-[12px] text-fg-3 sm:inline">{c.hash}</span>
      </button>
    </li>
  );
}

/** A project's commits on one day: a node on the day's rail, its name and branch, then the commits in a card. */
function ProjectCluster({ day, p, ctx }: { day: string; p: FeedProject; ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  const shown = open ? p.commits : p.commits.slice(0, SHOWN);
  const many = p.branches.length > 1;
  // One author for the whole card: named once beside the project (unless it's you), not on every line.
  const who = new Set(p.commits.map((c) => (c.mine ? "\0you" : (c.author ?? ""))));
  const soleAuthor = who.size === 1 && !p.commits[0].mine ? p.commits[0].author : undefined;
  return (
    <li className="relative pl-8">
      <span aria-hidden className="absolute top-0 -left-3 grid size-6 place-items-center rounded-full border border-line bg-surface text-fg-3">
        <FolderGit2 size={13} strokeWidth={2} />
      </span>
      <h3 className="flex min-w-0 flex-wrap items-baseline gap-x-2 leading-6">
        <TextButton onClick={() => ctx.actions.open(p.project)} className="font-medium">
          {p.project}
        </TextButton>
        {!many && p.branches[0] && <span className="max-w-60 truncate font-mono text-[12px] text-fg-2">{p.branches[0]}</span>}
        <span className="text-[12px] text-fg-3">
          {plural(p.commits.length, "commit")}
          {many && ` on ${p.branches.length} branches`}
        </span>
        {soleAuthor && (
          <span className="inline-flex min-w-0 items-center gap-1 text-[12px] text-fg-2">
            <UserRound aria-hidden size={12} className="shrink-0 text-fg-3" />
            <span className="sr-only">by </span>
            {soleAuthor}
          </span>
        )}
      </h3>
      <Card className="mt-2 overflow-hidden">
        <ul aria-label={`${p.project}, ${day}`} className="divide-y divide-line">
          {shown.map((c) => (
            <CommitLine key={c.hash} c={c} showBranch={many} showAuthor={who.size > 1} onOpen={() => ctx.actions.openTab(p.project, "history")} />
          ))}
        </ul>
        {p.commits.length > SHOWN && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="block w-full border-t border-line px-4 py-2 text-left text-[12.5px] text-brand-text transition-colors hover:bg-hover"
          >
            {open ? "Show fewer" : `Show ${p.commits.length - SHOWN} more`}
          </button>
        )}
      </Card>
    </li>
  );
}

function DaySection({ day, ctx }: { day: FeedDay; ctx: Ctx }) {
  return (
    <section aria-labelledby={`activity-${day.key}`}>
      <h2 id={`activity-${day.key}`} className="mb-3 flex flex-wrap items-baseline gap-x-2 text-[13.5px]">
        <span className="font-semibold text-fg">{day.label}</span>
        <span className="text-[12.5px] text-fg-3">
          {plural(day.commits, "commit")} in {plural(day.projects.length, "project")}
        </span>
      </h2>
      {/* The rail: one node per project that day. */}
      <ol className="ml-3 space-y-5 border-l border-line">
        {day.projects.map((p) => (
          <ProjectCluster key={p.project} day={day.label} p={p} ctx={ctx} />
        ))}
      </ol>
    </section>
  );
}

/**
 * The Activity page: every commit on a local branch in any project, by anyone,
 * as a feed. Days lead; under each, the projects worked on, each with its
 * commits. Search, Mine and Author narrow it; it reads 30 days at a time.
 * Hidden projects are left out; merges too.
 */
export default function ActivityView({ ctx }: { ctx: Ctx }) {
  const [log, setLog] = useState<WorkLog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState(STEP);
  const [pending, setPending] = useState(true);
  const [query, setQuery] = useState("");
  const [mine, setMine] = useState(false);
  const [author, setAuthor] = useState<string | null>(null);
  // Bumped by the top bar's refresh.
  const [check, setCheck] = useState(0);

  // On open, further back on "Show 30 more days", fresh after a refresh or rescan, and every few minutes while visible.
  const scannedAt = ctx.scannedAt;
  const first = useRef(true);
  useEffect(() => {
    let live = true;
    const load = (fresh: boolean) =>
      fetchLog(days, fresh)
        .then((l) => {
          if (!live) return;
          setLog(l);
          setError(null);
        })
        .catch((e: Error) => live && setError(e.message))
        .finally(() => live && setPending(false));
    load(!first.current);
    first.current = false;
    const timer = setInterval(() => {
      if (!document.hidden) load(false);
    }, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [days, check, scannedAt]);

  useRefresh(() => {
    setPending(true);
    setCheck((n) => n + 1);
  });
  const more = () => {
    setPending(true);
    setDays((d) => Math.min(d + STEP, MAX_DAYS));
  };

  const hidden = useMemo(() => new Set(ctx.items.filter((i) => i.project.hidden).map((i) => i.project.name)), [ctx.items]);
  const all = useMemo(() => (log?.entries ?? []).filter((e) => !hidden.has(e.project)), [log, hidden]);
  const searched = useMemo(() => all.filter((e) => matchesEntry(e, query)), [all, query]);
  const authors = useMemo(() => activityAuthors(searched), [searched]);
  const rows = useMemo(() => searched.filter((e) => (!mine || e.mine) && (author === null || e.author === author)), [searched, mine, author]);
  const feed = useMemo(() => feedDays(rows), [rows]);
  const projects = new Set(rows.map((e) => e.project)).size;
  const filtered = query.trim() !== "" || mine || author !== null;

  return (
    <>
      {/* No page header: the feed leads, as on the Dashboard. The heading stays for screen readers. */}
      <h1 className="sr-only">Activity</h1>
      <PageBody>
        <div aria-busy={pending} className="max-w-4xl">
          <FilterBar value={query} onChange={setQuery} placeholder="Filter by message, project, branch, author or hash" className="px-0! pt-0! pb-5">
            {all.some((e) => e.mine) && (
              <Chip active={mine} onClick={() => setMine((v) => !v)} count={searched.filter((e) => e.mine).length}>
                Mine
              </Chip>
            )}
            {authors.length > 1 && (
              <Menu
                label="Filter by author"
                icon={UserRound}
                variant={author ? "primary" : "secondary"}
                text={author ?? "Author"}
                items={[
                  { label: "Anyone", checked: author === null, onSelect: () => setAuthor(null) },
                  ...authors.map((a) => ({ label: `${a.name}${a.mine ? " (you)" : ""} · ${a.commits}`, checked: a.name === author, onSelect: () => setAuthor(a.name) })),
                ]}
              />
            )}
          </FilterBar>

          {error && (
            <p role="alert" className="mb-5 rounded-lg border border-bad-line bg-bad-soft px-5 py-3 text-[13px] text-bad">
              Couldn&apos;t read commits: {error}
            </p>
          )}

          <div className={`transition-opacity ${pending && log ? "opacity-60" : ""}`}>
            {!log && !error ? (
              <p className="py-6 text-[13px] text-fg-2">
                <LoaderCircle aria-hidden size={18} className="mr-2 inline animate-spin text-brand" />
                Reading commits from every project…
              </p>
            ) : feed.length === 0 ? (
              <Card>
                {filtered && all.length > 0 ? (
                  <EmptyState icon={GitCommitHorizontal} title="No commits match">
                    Clear the filter to see all {all.length}.
                  </EmptyState>
                ) : (
                  <EmptyState icon={History} title={`No commits in the last ${days} days`}>
                    Nothing was committed to a local branch in any project.
                  </EmptyState>
                )}
              </Card>
            ) : (
              <div className="space-y-8">
                {feed.map((d) => (
                  <DaySection key={d.key} day={d} ctx={ctx} />
                ))}
              </div>
            )}
          </div>

          {log && (
            <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-[12.5px] text-fg-2">
              <span className="tabular-nums">
                {plural(rows.length, "commit")} in {plural(projects, "project")} over the last {days} days
                <span className="text-fg-3"> · local branches, merges left out</span>
              </span>
              {days < MAX_DAYS && (
                <Button size="sm" variant="secondary" icon={pending ? LoaderCircle : History} spin={pending} disabled={pending} onClick={more}>
                  Show {Math.min(STEP, MAX_DAYS - days)} more days
                </Button>
              )}
            </footer>
          )}
        </div>
      </PageBody>
    </>
  );
}
