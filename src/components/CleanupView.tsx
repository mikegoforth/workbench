"use client";

import { useEffect, useMemo, useRef, useState, type Dispatch, type MouseEvent, type ReactNode, type SetStateAction } from "react";
import {
  ArrowLeft,
  ChevronRight,
  CircleCheck,
  Clock,
  Container,
  Database,
  FolderGit2,
  GitBranch,
  GitMerge,
  Hammer,
  HardDrive,
  Inbox,
  Layers,
  LoaderCircle,
  Package,
  Trash2,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { formatBytes, olderThan, plural, timeAgo } from "@/lib/format";
import type { ArchiveList, CleanupDisk, CleanupDocker, CleanupGit, CleanupResult, RecentProject } from "@/lib/types";
import { DockerNotice } from "./Docker";
import { PARTS, ProjectBars, SpaceRadial, type Part, type PartKey, type ProjectRow } from "./CleanupCharts";
import { Badge, Button, Card, Chip, Dialog, EmptyState, PageBody, Segmented, TABLE, TD, TH } from "./ui";
import type { Ctx } from "./model";
import { staleProjects } from "./stale";
import { forgetCleanupSummary } from "./useCleanupSummary";
import { useRefresh } from "./useRefresh";

/*
 * Cleanup works like a disk cleaner: a scan, a summary, a review, one clean.
 *
 * The overview leads with everything found as one number, split by kind
 * (click a part to review it), a card per area, and the projects holding the
 * most. "Review and clean up" opens the review: every category in a list on
 * the left with its size and a tick for all of it, the chosen category's
 * items on the right, and one bar along the bottom that adds up what's ticked
 * across every category, with the one Clean up button. Safe picks (build
 * cache, untagged images, merged branches) come ticked; nothing goes without
 * a confirmation that lists exactly what will. A stale project is archived
 * into one .tar.gz (everything but what it can rebuild; lib/archive.ts) or
 * hidden; the Archived page (ArchivedView) lists archives and restores them.
 */

const DAY = 86_400_000;
/** Folders in a project untouched this long are an easy pick. */
const UNTOUCHED_MS = 30 * DAY;
const TOP_PROJECTS = 8;

type Area = "docker" | "folders" | "git" | "projects";
type Cat = PartKey | "merged" | "gone" | "stashes" | "stale";

const CAT_ICON: Record<Cat, LucideIcon> = {
  cache: Layers,
  images: Package,
  volumes: Database,
  containers: Container,
  deps: Package,
  builds: Hammer,
  merged: GitMerge,
  gone: GitBranch,
  stashes: Inbox,
  stale: Clock,
};

const AREAS: { id: Area; label: string; icon: LucideIcon }[] = [
  { id: "docker", label: "Docker", icon: Container },
  { id: "folders", label: "Project folders", icon: FolderGit2 },
  { id: "git", label: "Git", icon: GitBranch },
  { id: "projects", label: "Projects", icon: Clock },
];

interface Loaded<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}
const START = { data: null, error: null, loading: true };

async function getJSON<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
  return body as T;
}

const remove = <T,>(body: object) =>
  getJSON<{ result: CleanupResult; data: T }>("/api/cleanup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const sum = (xs: { bytes?: number }[]) => xs.reduce((n, x) => n + (x.bytes ?? 0), 0);
/** "1 branch", "3 branches". */
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isDeps = (kind: string) => kind === "Dependencies" || kind === "Python environment";

// ---- Selectable tables ----

/** A row: its cells, what the confirmation calls it, and what it frees. `disabled` says why it can't be picked. */
interface Line {
  key: string;
  label: string;
  bytes?: number;
  cells: ReactNode[];
  disabled?: string;
}

interface Group {
  id: string;
  title?: ReactNode;
  aside?: ReactNode;
  lines: Line[];
}

interface Column {
  label: string;
  className?: string;
}

function Tick({ label, checked, mixed = false, disabled = false, onChange }: { label: string; checked: boolean; mixed?: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      ref={(el) => {
        if (el) el.indeterminate = mixed;
      }}
      onChange={(e) => onChange(e.target.checked)}
      className="size-4 accent-brand"
    />
  );
}

const pickable = (lines: Line[]) => lines.filter((l) => !l.disabled).map((l) => l.key);
const tickState = (keys: string[], selected: Set<string>) => {
  const n = keys.filter((k) => selected.has(k)).length;
  return { checked: keys.length > 0 && n === keys.length, mixed: n > 0 && n < keys.length };
};

/** A table of items with a tick on each row, each group and the whole table. A click anywhere on a row ticks it. */
function SelectTable({ label, columns, groups, selected, onSet }: { label: string; columns: Column[]; groups: Group[]; selected: Set<string>; onSet: (keys: string[], on: boolean) => void }) {
  const all = pickable(groups.flatMap((g) => g.lines));
  const onRow = (line: Line) => (e: MouseEvent) => {
    if (line.disabled || (e.target as HTMLElement).closest("a, button, input, label")) return;
    onSet([line.key], !selected.has(line.key));
  };
  return (
    <div className="overflow-x-auto">
      <table className={TABLE} aria-label={label}>
        <thead>
          <tr>
            <th scope="col" className={`${TH} w-10 pr-0 pl-5`}>
              <Tick label={`Select all: ${label}`} {...tickState(all, selected)} disabled={all.length === 0} onChange={(on) => onSet(all, on)} />
            </th>
            {columns.map((c) => (
              <th key={c.label} scope="col" className={`${TH} ${c.className ?? ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((g) => {
          const keys = pickable(g.lines);
          return (
            <tbody key={g.id}>
              {g.title && (
                <tr className="bg-bg/60">
                  <td className={`${TD} py-2.5 pr-0 pl-5`}>
                    <Tick label={`Select all in ${g.id}`} {...tickState(keys, selected)} disabled={keys.length === 0} onChange={(on) => onSet(keys, on)} />
                  </td>
                  <td colSpan={columns.length} className={`${TD} py-2.5`}>
                    <span className="font-medium text-fg">{g.title}</span>
                    {g.aside && <span className="ml-2 text-fg-3">{g.aside}</span>}
                  </td>
                </tr>
              )}
              {g.lines.map((line) => (
                <tr
                  key={line.key}
                  onClick={onRow(line)}
                  title={line.disabled}
                  className={`transition-colors ${line.disabled ? "" : "cursor-pointer hover:bg-hover"} ${selected.has(line.key) ? "bg-brand-soft hover:bg-brand-soft" : ""}`}
                >
                  <td className={`${TD} pr-0 pl-5`}>
                    <Tick label={`Select ${line.label}`} checked={selected.has(line.key)} disabled={!!line.disabled} onChange={(on) => onSet([line.key], on)} />
                  </td>
                  {line.cells.map((cell, i) => (
                    <td key={i} className={`${TD} ${columns[i]?.className ?? ""}`}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

// ---- Pieces ----

const Mono = ({ children, title }: { children: ReactNode; title?: string }) => (
  <span className="block font-mono text-[12.5px] wrap-anywhere text-fg" title={title}>
    {children}
  </span>
);

const Muted = ({ children }: { children: ReactNode }) => <span className="text-fg-3">{children}</span>;

/** A size with a bar against the biggest in the list. */
function SizeBar({ bytes, max }: { bytes: number; max: number }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="w-16 shrink-0 text-right tabular-nums">{formatBytes(bytes)}</span>
      <span aria-hidden className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-line sm:block">
        <span className="block h-full rounded-full" style={{ width: `${Math.max(3, (bytes / Math.max(max, 1)) * 100)}%`, background: "var(--line-strong)" }} />
      </span>
    </span>
  );
}

function Loading({ what }: { what: string }) {
  return (
    <p className="flex items-center gap-2 px-5 py-5 text-[13px] text-fg-3">
      <LoaderCircle aria-hidden size={16} className="animate-spin" />
      {what}…
    </p>
  );
}

// ---- After cleaning ----

interface Outcome {
  removed: number;
  freed: number;
  failed: CleanupResult["failed"];
}

/** What a clean did: the space freed, big, and anything that couldn't go. */
function OutcomeCard({ outcome, onClose }: { outcome: Outcome; onClose: () => void }) {
  const ok = outcome.failed.length === 0;
  return (
    <Card role="status" className={`flex gap-4 p-5 ${ok ? "" : "border-warn-line"}`}>
      <span aria-hidden className={`grid size-11 shrink-0 place-items-center rounded-full ${ok ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn"}`}>
        {ok ? <CircleCheck size={22} /> : <TriangleAlert size={22} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[22px] leading-tight font-normal text-fg">
          {outcome.freed > 0 ? `${formatBytes(outcome.freed)} freed` : outcome.removed > 0 ? "Cleaned up" : "Nothing was cleaned up"}
        </p>
        <p className="mt-1 text-[13px] text-fg-2">
          {outcome.removed > 0 ? `${count(outcome.removed, "item")} removed or hidden.` : ""}
          {!ok && ` ${count(outcome.failed.length, "item")} couldn't be:`}
        </p>
        {!ok && (
          <ul className="mt-1 space-y-0.5 text-[13px] text-fg-2">
            {outcome.failed.slice(0, 8).map((f) => (
              <li key={f.item + f.error}>
                <span className="font-mono text-[12.5px] text-fg">{f.item}</span>: {f.error}
              </li>
            ))}
            {outcome.failed.length > 8 && <li>and {outcome.failed.length - 8} more</li>}
          </ul>
        )}
      </div>
      <Button variant="plain" size="sm" icon={X} onClick={onClose} aria-label="Dismiss" className="-mt-1 -mr-2 self-start" />
    </Card>
  );
}

// ---- Confirmation ----

interface Plan {
  title: string;
  /** The confirm button's label. */
  action: string;
  /** Deletes something (red button), as opposed to archiving or hiding. */
  destructive: boolean;
  /** Under the title: what it frees. */
  summary: string;
  sections: { title: string; lines: Line[] }[];
  warnings: string[];
  notes: string[];
}

function ConfirmDialog({ plan, onClose, onConfirm }: { plan: Plan; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog labelledBy="cleanup-confirm-title" describedBy="cleanup-confirm-summary" onClose={busy ? () => {} : onClose} className="max-w-xl">
      <header className="border-b border-line px-6 pt-5 pb-4">
        <h2 id="cleanup-confirm-title" className="text-[18px] font-normal text-fg">
          {plan.title}
        </h2>
        <p id="cleanup-confirm-summary" className="mt-0.5 text-[13px] text-fg-3">
          {plan.summary}
        </p>
      </header>
      <div tabIndex={0} aria-label="What this does" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-4 focus-visible:-outline-offset-2">
        {plan.warnings.map((w) => (
          <p key={w} className="mb-2 flex gap-2 rounded border border-warn-line bg-warn-soft px-3 py-2 text-[13px] text-fg">
            <TriangleAlert aria-hidden size={16} className="mt-px shrink-0 text-warn" />
            {w}
          </p>
        ))}
        {plan.notes.map((n) => (
          <p key={n} className="mb-2 text-[13px] text-fg-2">
            {n}
          </p>
        ))}
        {plan.sections.map((s) => (
          <section key={s.title} className="mt-3">
            <h3 className="mb-1 flex justify-between text-[12.5px] font-medium text-fg-2">
              {s.title}
              {sum(s.lines) > 0 && <span className="font-normal text-fg-3 tabular-nums">{formatBytes(sum(s.lines))}</span>}
            </h3>
            <ul className="divide-y divide-line rounded border border-line text-[13px]">
              {s.lines.map((l) => (
                <li key={l.key} className="flex items-baseline justify-between gap-3 px-3 py-1.5">
                  <span className="min-w-0 font-mono text-[12.5px] wrap-anywhere text-fg">{l.label}</span>
                  {!!l.bytes && <span className="shrink-0 text-fg-3 tabular-nums">{formatBytes(l.bytes)}</span>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <footer className="flex items-center justify-end gap-2 border-t border-line px-6 py-4">
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant={plan.destructive ? "danger" : "primary"}
          icon={busy ? LoaderCircle : plan.destructive ? Trash2 : undefined}
          spin={busy}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onConfirm();
          }}
        >
          {busy ? "Working…" : plan.action}
        </Button>
      </footer>
    </Dialog>
  );
}

// ---- The page ----

interface Category {
  id: Cat;
  area: Area;
  label: string;
  description: string;
  lines: Line[];
  /** What the table shows (filters may narrow it). */
  groups: Group[];
  columns: Column[];
  /** Counts rather than sizes (git, projects). */
  counted?: boolean;
  /** Ticked when the review opens. */
  recommended?: boolean;
  warning?: string;
  empty: string;
  filters?: ReactNode;
}

export default function CleanupView({ ctx, recent }: { ctx: Ctx; recent: RecentProject[] }) {
  const [docker, setDocker] = useState<Loaded<CleanupDocker>>(START);
  const [git, setGit] = useState<Loaded<CleanupGit>>(START);
  const [disk, setDisk] = useState<Loaded<CleanupDisk>>(START);
  const [archives, setArchives] = useState<Loaded<ArchiveList>>(START);
  const [staleAction, setStaleAction] = useState<"archive" | "hide">("archive");
  const [reload, setReload] = useState(0);

  const [mode, setMode] = useState<"overview" | "review">("overview");
  const [cat, setCat] = useState<Cat>("cache");
  const [onlyUntouched, setOnlyUntouched] = useState(false);
  const [folderProject, setFolderProject] = useState<string | null>(null);
  const [folderGroup, setFolderGroup] = useState<"size" | "project">("size");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [plan, setPlan] = useState<Plan | null>(null);
  const [focusPart, setFocusPart] = useState<PartKey | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const top = useRef<HTMLDivElement>(null);

  // The server answers from its last reading at once (measured in the background since the
  // app opened), renewing an old one meanwhile: while it says so, ask again every few seconds.
  // The top bar's refresh (reload > 0) waits for fresh readings instead.
  useEffect(() => {
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const load = <T extends object>(section: string, set: Dispatch<SetStateAction<Loaded<T>>>, fresh: boolean, tries = 0) =>
      getJSON<T>(`/api/cleanup?section=${section}${fresh ? "&fresh=1" : ""}`).then(
        (data) => {
          if (cancelled) return;
          set({ data, error: null, loading: false });
          if ((data as { refreshing?: boolean }).refreshing && tries < 40) timers.push(setTimeout(() => load(section, set, false, tries + 1), 3000));
        },
        (e: Error) => {
          if (!cancelled) set((prev) => ({ data: prev.data, error: e.message, loading: false }));
        }
      );
    const fresh = reload > 0;
    load("docker", setDocker, fresh);
    load("git", setGit, fresh);
    load("disk", setDisk, fresh);
    load<ArchiveList>("archived", setArchives, false);
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, [reload]);

  // A new view or category starts at the top of the page.
  useEffect(() => {
    top.current?.scrollIntoView({ block: "start" });
  }, [mode, cat]);

  // Scanning again keeps what's shown (dimmed) until the new numbers arrive.
  const scanAgain = () => {
    const busy = <T,>(l: Loaded<T>) => ({ ...l, loading: true });
    setDocker(busy);
    setGit(busy);
    setDisk(busy);
    setArchives(busy);
    setOutcome(null);
    setSelected(new Set());
    setReload((n) => n + 1);
    forgetCleanupSummary();
  };
  // The top bar's refresh scans again, measuring the project folders afresh.
  useRefresh(scanAgain);
  const setKeys = (keys: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });

  const projects = useMemo(() => new Map(ctx.items.map((i) => [i.project.name, i])), [ctx.items]);
  const running = useMemo(() => new Set(ctx.items.filter((i) => i.state.bay === "running").map((i) => i.project.name)), [ctx.items]);
  const lastCommit = (name: string) => projects.get(name)?.project.lastCommitDate;
  const untouched = (project: string) => olderThan(lastCommit(project), UNTOUCHED_MS);
  const projectLink = (name: string | null, key?: string) =>
    name && projects.has(name) ? (
      <button key={key} type="button" onClick={() => ctx.actions.open(name)} className="text-left text-brand-text hover:underline">
        {name}
      </button>
    ) : (
      <Muted key={key}>{name ?? "No project"}</Muted>
    );

  // ---- Docker ----
  const d = docker.data;
  const dockerUp = d?.docker.state === "running" && !d.error;
  const dockerColumns: Column[] = [{ label: "Name" }, { label: "Belongs to" }, { label: "Size", className: "text-right tabular-nums whitespace-nowrap" }, { label: "Age", className: "whitespace-nowrap" }];
  const cacheLines: Line[] =
    dockerUp && d.buildCache.bytes > 0
      ? [
          {
            key: "build-cache",
            label: "Build cache",
            bytes: d.buildCache.bytes,
            cells: [<Mono key="n">All unused build cache</Mono>, <Muted key="b">{count(d.buildCache.entries, "entry", "entries")}</Muted>, formatBytes(d.buildCache.bytes), <Muted key="w">Comes back with the next builds</Muted>],
          },
        ]
      : [];
  const imageLines: Line[] = dockerUp
    ? d.images.map((i) => ({
        key: `image:${i.id}`,
        label: i.tags[0] ?? `untagged ${i.id.replace(/^sha256:/, "").slice(0, 12)}`,
        bytes: i.bytes,
        cells: [
          <Mono key="n" title={i.id}>
            {i.tags.length > 0 ? i.tags.join(", ") : i.id.replace(/^sha256:/, "").slice(0, 12)}
          </Mono>,
          i.tags.length > 0 ? (
            <Muted key="b">Pull or build it again</Muted>
          ) : (
            <span key="b" className="flex flex-wrap items-center gap-2">
              <Muted>Untagged, left over from a rebuild</Muted>
              <Badge tone="ok">Recommended</Badge>
            </span>
          ),
          formatBytes(i.bytes),
          <Muted key="w">{i.createdAt ? `Built ${timeAgo(i.createdAt)}` : ""}</Muted>,
        ],
      }))
    : [];
  const volumeLines: Line[] = dockerUp
    ? d.volumes.map((v) => ({
        key: `volume:${v.name}`,
        label: v.name,
        bytes: v.bytes,
        cells: [
          <span key="n" className="flex flex-wrap items-center gap-2">
            <Mono title={v.name}>{v.anonymous ? `${v.name.slice(0, 12)}…` : v.name}</Mono>
            {!v.anonymous && <Badge tone="warn">Holds data</Badge>}
          </span>,
          v.project ? projectLink(v.project, "b") : <Muted key="b">{v.stack ? `Stack ${v.stack}` : v.anonymous ? "Anonymous" : "Made outside Compose"}</Muted>,
          formatBytes(v.bytes),
          <Muted key="w">{v.volume ? `“${v.volume}” in its compose file` : ""}</Muted>,
        ],
      }))
    : [];
  const containerLines: Line[] = dockerUp
    ? d.containers.map((c) => ({
        key: `container:${c.id}`,
        label: c.name,
        bytes: c.bytes,
        cells: [
          <Mono key="n">{c.name}</Mono>,
          c.project ? projectLink(c.project, "b") : <Muted key="b">{c.stack ? `Stack ${c.stack}` : "No project"}</Muted>,
          c.bytes > 0 ? formatBytes(c.bytes) : <Muted key="s">–</Muted>,
          <Muted key="w">{c.finishedAt ? `Stopped ${timeAgo(c.finishedAt)}` : c.state === "created" ? "Never started" : "Stopped"}</Muted>,
        ],
      }))
    : [];

  // ---- Project folders ----
  const folders = useMemo(() => disk.data?.folders ?? [], [disk.data]);
  const folderLine = (f: (typeof folders)[number], max: number): Line => {
    const last = lastCommit(f.project);
    return {
      key: `folder:${f.project}\n${f.path}`,
      label: `${f.project}/${f.path}`,
      bytes: f.bytes,
      disabled: running.has(f.project) ? `${f.project} is running. Stop it to remove its folders.` : undefined,
      cells: [
        folderGroup === "project" ? (
          <Mono key="f">{f.path}</Mono>
        ) : (
          <span key="f" className="block min-w-0">
            {projectLink(f.project)}
            <Mono>{f.path}</Mono>
          </span>
        ),
        <span key="k" className="flex flex-wrap items-center gap-2">
          {f.kind}
          {running.has(f.project) && <Badge tone="info">Running</Badge>}
        </span>,
        <Mono key="r">{f.rebuild}</Mono>,
        <SizeBar key="s" bytes={f.bytes} max={max} />,
        <Muted key="l">{last ? timeAgo(last) : "–"}</Muted>,
      ],
    };
  };
  const folderCategory = (deps: boolean) => {
    const all = folders.filter((f) => isDeps(f.kind) === deps);
    const shown = all.filter((f) => (!onlyUntouched || untouched(f.project)) && (!folderProject || f.project === folderProject));
    const max = Math.max(0, ...shown.map((f) => f.bytes));
    const groups: Group[] =
      folderGroup === "project"
        ? [...new Set(shown.map((f) => f.project))]
            .map((p) => ({ project: p, items: shown.filter((f) => f.project === p) }))
            .sort((a, b) => sum(b.items) - sum(a.items))
            .map(({ project, items }) => ({ id: project, title: projectLink(project), aside: `${formatBytes(sum(items))} in ${count(items.length, "folder")}`, lines: items.map((f) => folderLine(f, max)) }))
        : [{ id: "folders", lines: shown.map((f) => folderLine(f, max)) }];
    return { lines: all.map((f) => folderLine(f, max)), groups };
  };
  const deps = folderCategory(true);
  const builds = folderCategory(false);
  const folderFilters = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-5 py-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip active={onlyUntouched} onClick={() => setOnlyUntouched((v) => !v)}>
          Projects untouched for 30 days
        </Chip>
        {folderProject && (
          <Button size="sm" variant="secondary" icon={X} onClick={() => setFolderProject(null)} title="Show every project">
            {folderProject}
          </Button>
        )}
      </div>
      <div className="ml-auto">
        <Segmented label="Group folders" value={folderGroup} onChange={setFolderGroup} items={[{ id: "size", label: "By size" }, { id: "project", label: "By project" }]} />
      </div>
    </div>
  );

  // ---- Git ----
  const gitProjects = git.data?.projects ?? [];
  const gitCategory = (which: "merged" | "gone" | "stashes") => {
    const groups: Group[] = gitProjects
      .map((p) => ({
        id: p.project,
        title: projectLink(p.project),
        lines:
          which === "stashes"
            ? p.stashes.map((s) => ({
                key: `git:${p.project}\nstash\n${s.sha}`,
                label: `${p.project}: ${s.message}`,
                cells: [
                  <span key="n" className="flex items-center gap-2">
                    <Inbox aria-hidden size={14} className="shrink-0 text-fg-3" />
                    <span className="min-w-0 wrap-anywhere text-fg">{s.message}</span>
                  </span>,
                  <Muted key="d">{timeAgo(s.date)}</Muted>,
                ],
              }))
            : p.branches
                .filter((b) => b.kind === which)
                .map((b) => ({
                  key: `git:${p.project}\nbranch\n${b.name}`,
                  label: `${p.project}: ${b.name}`,
                  cells: [
                    <span key="n" className="flex items-center gap-2">
                      <GitBranch aria-hidden size={14} className="shrink-0 text-fg-3" />
                      <Mono>{b.name}</Mono>
                      {which === "merged" && p.base && <Muted>into {p.base}</Muted>}
                    </span>,
                    <Muted key="d">{timeAgo(b.lastCommitDate)}</Muted>,
                  ],
                })),
      }))
      .filter((g) => g.lines.length > 0)
      .map((g) => ({ ...g, aside: count(g.lines.length, which === "stashes" ? "stash" : "branch", which === "stashes" ? "stashes" : "branches") }));
    return { lines: groups.flatMap((g) => g.lines), groups };
  };
  const merged = gitCategory("merged");
  const gone = gitCategory("gone");
  const stashes = gitCategory("stashes");

  // ---- Stale projects ----
  const stale = staleProjects(ctx.items, recent);
  const folderBytes = (name: string) => sum(folders.filter((f) => f.project === name));
  const staleLines: Line[] = stale.map(({ project: p }) => {
    const changes = (p.uncommittedChanges ?? 0) + (p.untrackedFiles ?? 0);
    return {
      key: `stale:${p.name}`,
      label: p.name,
      cells: [
        projectLink(p.name, "n"),
        <Muted key="l">{timeAgo(p.lastCommitDate!)}</Muted>,
        <Mono key="b">{p.branch ?? "–"}</Mono>,
        changes > 0 ? (
          <Badge key="c" tone="warn">
            {plural(changes, "change")}
          </Badge>
        ) : (
          <Muted key="c">None</Muted>
        ),
        disk.data ? folderBytes(p.name) > 0 ? formatBytes(folderBytes(p.name)) : <Muted key="s">–</Muted> : <Muted key="s">…</Muted>,
      ],
    };
  });

  const archiveDir = archives.data?.dir ?? "the .archived folder";

  // ---- Categories ----
  const folderColumns: Column[] = [{ label: "Folder" }, { label: "What it is", className: "whitespace-nowrap" }, { label: "Comes back with" }, { label: "Size", className: "whitespace-nowrap" }, { label: "Last commit", className: "whitespace-nowrap" }];
  const gitColumns: Column[] = [{ label: "Branch or stash" }, { label: "Last commit", className: "whitespace-nowrap" }];
  const categories: Category[] = [
    { id: "cache", area: "docker", label: "Build cache", description: "Layers Docker kept from earlier builds to make the next ones faster. It builds them again as needed.", lines: cacheLines, groups: [{ id: "cache", lines: cacheLines }], columns: dockerColumns, recommended: true, empty: "No unused build cache." },
    { id: "images", area: "docker", label: "Unused images", description: "Images no container uses, stopped ones included. A pull or build brings one back; untagged ones are leftovers from rebuilds.", lines: imageLines, groups: [{ id: "images", lines: imageLines }], columns: dockerColumns, empty: "Every image is in use." },
    {
      id: "volumes",
      area: "docker",
      label: "Unused volumes",
      description: "Volumes no container uses. Anonymous ones are usually safe to remove.",
      warning: "A compose stack's named volume (Holds data) keeps its data, like a database. Removing one deletes that data for good.",
      lines: volumeLines,
      groups: [{ id: "volumes", lines: volumeLines }],
      columns: dockerColumns,
      empty: "Every volume is in use.",
    },
    { id: "containers", area: "docker", label: "Stopped containers", description: "Containers that aren't running. Each keeps its image in use; its stack makes it again on the next start.", lines: containerLines, groups: [{ id: "containers", lines: containerLines }], columns: dockerColumns, empty: "No stopped containers." },
    { id: "deps", area: "folders", label: "Dependencies", description: "node_modules and Python environments. An install brings them back, the next time you work on the project.", lines: deps.lines, groups: deps.groups, columns: folderColumns, empty: "No dependency folders of 1 MB or more.", filters: folderFilters },
    { id: "builds", area: "folders", label: "Builds and caches", description: "Build output and tool caches git ignores. The next build makes them again.", lines: builds.lines, groups: builds.groups, columns: folderColumns, empty: "No build or cache folders of 1 MB or more.", filters: folderFilters },
    { id: "merged", area: "git", label: "Merged branches", description: "Local branches already in the default branch, so deleting them loses nothing. Only local branches are deleted.", lines: merged.lines, groups: merged.groups, columns: gitColumns, counted: true, recommended: true, empty: "No merged branches." },
    {
      id: "gone",
      area: "git",
      label: "Remote branch deleted",
      description: "Local branches whose remote branch was deleted, usually after a squash merge. They aren't merged here.",
      warning: "Any commit on these branches that was never pushed is deleted with them.",
      lines: gone.lines,
      groups: gone.groups,
      columns: gitColumns,
      counted: true,
      empty: "No branches lost their remote.",
    },
    { id: "stashes", area: "git", label: "Stashes", description: "Work set aside with git stash. Dropped stashes can't be brought back from Workbench.", lines: stashes.lines, groups: stashes.groups, columns: gitColumns, counted: true, empty: "No stashes." },
    {
      id: "stale",
      area: "projects",
      label: "Stale projects",
      description: `Git projects with no commits in 3 months that you haven't opened here lately. Archiving one keeps all of it (history, uncommitted work, .env files) in one compressed file in ${archiveDir}, leaves out what it can rebuild, and removes the folder; the Archived page restores it. Hiding only takes it off your lists.`,
      lines: staleLines,
      groups: [{ id: "stale", lines: staleLines }],
      columns: [{ label: "Project" }, { label: "Last commit", className: "whitespace-nowrap" }, { label: "Branch" }, { label: "Uncommitted", className: "whitespace-nowrap" }, { label: "Rebuildable", className: "whitespace-nowrap" }],
      counted: true,
      empty: "Every project has had a commit in the last 3 months, or you opened it here lately.",
      filters: (
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3 text-[13px] text-fg-2">
          Ticked projects are
          <Segmented label="What happens to ticked stale projects" value={staleAction} onChange={setStaleAction} items={[{ id: "archive", label: "Archived" }, { id: "hide", label: "Hidden" }]} />
        </div>
      ),
    },
  ];
  const byId = new Map(categories.map((c) => [c.id, c]));
  const current = byId.get(cat)!;
  const allLines = categories.flatMap((c) => c.lines.map((line) => ({ line, cat: c })));
  const chosen = allLines.filter(({ line }) => selected.has(line.key));
  const chosenBytes = sum(chosen.map(({ line }) => line));
  const recommendedKeys = [...pickable(cacheLines), ...pickable(merged.lines), ...pickable(imageLines.filter((l) => l.label.startsWith("untagged ")))];
  const recommendedBytes = sum(allLines.filter(({ line }) => recommendedKeys.includes(line.key)).map(({ line }) => line));

  // ---- Overview numbers ----
  const parts: Part[] = PARTS.map(({ key, label }) => ({ key, label, bytes: sum(byId.get(key)!.lines) }));
  const total = sum(parts);
  const scanning = docker.loading || disk.loading || git.loading;
  const firstScan = (!d && docker.loading) || (!disk.data && disk.loading);
  const projectRows: ProjectRow[] = useMemo(() => {
    const up = d?.docker.state === "running";
    const entries: (readonly [string | null, PartKey, number])[] = [
      ...folders.map((f) => [f.project, isDeps(f.kind) ? "deps" : "builds", f.bytes] as const),
      ...(up ? d.volumes.map((v) => [v.project, "volumes", v.bytes] as const) : []),
      ...(up ? d.containers.map((c) => [c.project, "containers", c.bytes] as const) : []),
    ];
    const totals = new Map<string, Partial<Record<PartKey, number>>>();
    for (const [project, key, bytes] of entries) {
      if (!project || bytes <= 0) continue;
      const prev = totals.get(project) ?? {};
      totals.set(project, { ...prev, [key]: (prev[key] ?? 0) + bytes });
    }
    return [...totals]
      .map(([project, p]) => ({ project, parts: p, total: Object.values(p).reduce((n, b) => n + (b ?? 0), 0) }))
      .sort((a, b) => b.total - a.total)
      .slice(0, TOP_PROJECTS);
  }, [folders, d]);

  const review = (at?: Cat) => {
    setCat(at ?? categories.find((c) => c.lines.length > 0)?.id ?? "cache");
    setMode("review");
  };
  const reviewArea = (area: Area) => review(categories.find((c) => c.area === area && c.lines.length > 0)?.id ?? categories.find((c) => c.area === area)!.id);
  const onProject = (project: string) => {
    setFolderProject(project);
    setOnlyUntouched(false);
    review(folders.some((f) => f.project === project && isDeps(f.kind)) ? "deps" : "builds");
  };

  // ---- Cleaning ----
  const openPlan = () => {
    const sections = categories.map((c) => ({ title: c.id === "stale" ? (staleAction === "archive" ? "Archive" : "Hide") : c.label, lines: c.lines.filter((l) => selected.has(l.key)) })).filter((s) => s.lines.length > 0);
    const has = (id: Cat) => categories.find((c) => c.id === id)!.lines.some((l) => selected.has(l.key));
    const total = sections.reduce((n, s) => n + s.lines.length, 0);
    const onlyStale = sections.every((s) => s.title === "Archive" || s.title === "Hide");
    const destructive = !onlyStale || staleAction === "archive";
    const named = d?.volumes.filter((v) => !v.anonymous && selected.has(`volume:${v.name}`)).length ?? 0;
    const goneCount = gone.lines.filter((l) => selected.has(l.key)).length;
    const bytes = sum(sections.flatMap((s) => s.lines));
    const archiving = has("stale") && staleAction === "archive";
    setPlan({
      summary:
        bytes > 0
          ? `Frees about ${formatBytes(bytes)}${archiving ? ", plus what archiving saves" : ""}.`
          : archiving
            ? "Frees each project's space, less its archive."
            : destructive
              ? "Frees little space, but clears the clutter."
              : "Nothing on disk changes.",
      title: onlyStale ? `${staleAction === "archive" ? "Archive" : "Hide"} ${count(total, "project")}?` : `Clean up ${count(total, "item")}?`,
      action: onlyStale ? `${staleAction === "archive" ? "Archive" : "Hide"} ${total}` : `Clean up ${total}`,
      destructive,
      sections,
      warnings: [
        ...(named > 0 ? [`${count(named, "volume")} belong${named === 1 ? "s" : ""} to a compose stack and hold${named === 1 ? "s" : ""} its data, like a database. Removing ${named === 1 ? "it" : "them"} deletes that data for good.`] : []),
        ...(goneCount > 0 ? [`${count(goneCount, "branch", "branches")} ${goneCount === 1 ? "isn't" : "aren't"} merged here: any commit that was never pushed is deleted too.`] : []),
        ...(has("stashes") ? ["Dropped stashes can't be brought back from Workbench."] : []),
      ],
      notes: [
        ...(has("deps") || has("builds") ? ["Project folders come back with the command shown beside each, the next time you work on the project. A running project's folders are left alone."] : []),
        ...(has("images") || has("containers") ? ["Images come back with the next pull or build, and stopped containers with the next start of their stack."] : []),
        ...(has("cache") ? ["Without build cache, each image's next build takes longer."] : []),
        ...(has("stale") && staleAction === "archive"
          ? [`Each project is archived into one .tar.gz in ${archiveDir} with its history, uncommitted work and .env files (not node_modules or build output), checked, and then its folder is removed. Restore it from the Archived page any time. A running project is left alone.`]
          : []),
        ...(has("stale") && staleAction === "hide" ? ["Hidden projects move to Hidden projects in the account menu; nothing on disk changes."] : []),
      ],
    });
  };

  const clean = async () => {
    const keys = [...selected];
    const after = (prefix: string) => keys.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
    let removed = 0;
    const failed: CleanupResult["failed"] = [];
    const step = async <T,>(name: string, body: object | null, set: Dispatch<SetStateAction<Loaded<T>>>) => {
      if (!body) return;
      try {
        const { result, data } = await remove<T>(body);
        set({ data, error: null, loading: false });
        removed += result.removed;
        failed.push(...result.failed);
      } catch (e) {
        failed.push({ item: name, error: (e as Error).message });
      }
    };
    const dockerAsk = { containers: after("container:"), images: after("image:"), volumes: after("volume:"), buildCache: selected.has("build-cache") };
    await step("Docker", dockerAsk.containers.length + dockerAsk.images.length + dockerAsk.volumes.length > 0 || dockerAsk.buildCache ? { section: "docker", ...dockerAsk } : null, setDocker);
    const folderPicks = after("folder:").map((k) => ({ project: k.split("\n")[0], path: k.split("\n")[1] }));
    await step("Project folders", folderPicks.length > 0 ? { section: "disk", folders: folderPicks } : null, setDisk);
    const gitPicks = new Map<string, { project: string; branches: string[]; stashes: string[] }>();
    for (const k of after("git:")) {
      const [project, what, name] = k.split("\n");
      const entry = gitPicks.get(project) ?? { project, branches: [], stashes: [] };
      (what === "branch" ? entry.branches : entry.stashes).push(name);
      gitPicks.set(project, entry);
    }
    await step("Git", gitPicks.size > 0 ? { section: "git", projects: [...gitPicks.values()] } : null, setGit);
    const stalePicks = after("stale:");
    if (stalePicks.length > 0 && staleAction === "hide") {
      ctx.actions.setHidden(stalePicks, true);
      removed += stalePicks.length;
    }
    await step("Archiving", stalePicks.length > 0 && staleAction === "archive" ? { section: "archive", projects: stalePicks } : null, setArchives);
    if (stalePicks.length > 0 && staleAction === "archive") ctx.actions.rescan();
    forgetCleanupSummary();
    setOutcome({ removed, failed, freed: failed.length === 0 ? chosenBytes : 0 });
    setSelected(new Set());
    setPlan(null);
  };

  // How fresh the numbers are: when the oldest reading was taken, or that newer ones are coming.
  const readings = [docker.data, git.data, disk.data];
  const updating = readings.some((r) => r?.refreshing);
  const oldest = readings.every((r) => r?.measuredAt) ? readings.map((r) => r!.measuredAt!).sort()[0] : null;
  const freshness = updating ? "Updating…" : oldest && !scanning ? `Measured ${timeAgo(oldest)}` : null;

  // ---- Views ----
  /** When the numbers were measured (or that newer ones are coming), with a spinner while they are. */
  const freshnessNote = freshness && (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-normal text-fg-3">
      {updating && <LoaderCircle aria-hidden size={13} className="animate-spin" />}
      {freshness}
    </span>
  );

  const areaSummary = (area: Area) => {
    const cats = categories.filter((c) => c.area === area);
    const items = cats.reduce((n, c) => n + c.lines.length, 0);
    const bytes = sum(cats.flatMap((c) => c.lines));
    const loading = area === "docker" ? !d && docker.loading : area === "folders" ? !disk.data && disk.loading : area === "git" ? !git.data && git.loading : false;
    const value = loading ? null : area === "git" || area === "projects" ? String(items) : area === "docker" && d && !dockerUp ? "–" : formatBytes(bytes);
    const detail =
      area === "docker"
        ? d && !dockerUp
          ? "Docker isn't running"
          : cats.map((c) => `${c.lines.length} ${c.id === "cache" ? "cache" : c.label.toLowerCase().replace("unused ", "").replace("stopped ", "")}`).filter((s) => !s.startsWith("0 ")).join(" · ")
        : area === "folders"
          ? `${count(folders.length, "folder")} in ${count(new Set(folders.map((f) => f.project)).size, "project")}`
          : area === "git"
            ? `${count(merged.lines.length + gone.lines.length, "branch", "branches")} · ${count(stashes.lines.length, "stash", "stashes")}`
            : `No commits in 3 months${archives.data && archives.data.archives.length > 0 ? ` · ${archives.data.archives.length} archived` : ""}`;
    return { value, detail };
  };

  const overview = (
    <div className={`space-y-4 transition-opacity ${scanning && !firstScan ? "opacity-60" : ""}`}>
      {outcome && <OutcomeCard outcome={outcome} onClose={() => setOutcome(null)} />}
      <Card className="p-6">
        {firstScan ? (
          <Loading what="Scanning Docker, your project folders and git" />
        ) : (
          <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-medium text-fg-2">
                <HardDrive aria-hidden size={16} strokeWidth={2} className="text-fg-3" />
                Reclaimable space
                {freshnessNote && <span className="text-fg-3">·</span>}
                {freshnessNote}
              </p>
              <p className="mt-2 text-[48px] leading-none font-normal text-fg">{formatBytes(total)}</p>
              <p className="mt-2 text-[13px] text-fg-3">
                In Docker{dockerUp ? "" : " (not running, so not counted)"} and {count(new Set(folders.map((f) => f.project)).size, "project")}, plus {count(merged.lines.length + gone.lines.length + stashes.lines.length, "git leftover")} and {count(staleLines.length, "quiet project")}.
              </p>
              <div className="mt-6 flex flex-col items-start gap-2">
                <Button variant="primary" onClick={() => review()}>
                  Review and clean up
                </Button>
                <p className="max-w-sm text-[12.5px] text-fg-3">Nothing is removed until you confirm a list of exactly what goes.</p>
              </div>
            </div>
            {total > 0 && (
              <div className="min-w-0 lg:border-l lg:border-line lg:pl-10">
                <SpaceRadial parts={parts} focus={focusPart} onFocus={setFocusPart} onReview={(k) => review(k)} />
              </div>
            )}
          </div>
        )}
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {AREAS.map((a) => {
          const { value, detail } = areaSummary(a.id);
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => reviewArea(a.id)}
              className="group flex min-w-0 flex-col items-start rounded-lg border border-line bg-surface px-5 py-4 text-left transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-brand"
            >
              <span className="flex w-full items-center gap-2 text-[12.5px] font-medium text-fg-3">
                <a.icon aria-hidden size={15} strokeWidth={2} />
                {a.id === "projects" ? "Stale projects" : a.label}
                <ChevronRight aria-hidden size={15} className="ml-auto opacity-0 transition-opacity group-hover:opacity-100" />
              </span>
              <span className="mt-1.5 text-[24px] leading-tight font-normal text-fg">{value ?? <LoaderCircle aria-label="Scanning" size={20} className="mt-1 animate-spin text-fg-3" />}</span>
              <span className="mt-1 text-[12.5px] text-fg-3">{value === null ? "Scanning…" : detail}</span>
            </button>
          );
        })}
      </div>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-medium text-fg">Most space by project</h2>
            <p className="mt-0.5 text-[12.5px] text-fg-3">Folders and Docker data, top {TOP_PROJECTS}. Hover a bar for what it holds; click it to review that project&apos;s folders.</p>
          </div>
        </div>
        <div className="px-3 py-3">
          {firstScan ? (
            <Loading what="Scanning" />
          ) : projectRows.length > 0 ? (
            <ProjectBars rows={projectRows} onPick={onProject} />
          ) : (
            <EmptyState icon={CircleCheck} title="Nothing to show">
              No project holds folders or Docker data worth removing.
            </EmptyState>
          )}
        </div>
      </Card>
    </div>
  );

  const loadingOf = (c: Category) => (c.area === "docker" ? !d && docker.loading : c.area === "folders" ? !disk.data && disk.loading : c.area === "git" ? !git.data && git.loading : false);
  const errorOf = (c: Category) => (c.area === "docker" ? (docker.error ?? d?.error) : c.area === "folders" ? disk.error : c.area === "git" ? git.error : null);

  const rail = (
    <nav aria-label="Categories" className="border-b border-line py-2 lg:border-r lg:border-b-0">
      {AREAS.map((a) => (
        <div key={a.id} className="py-1">
          <p className="px-4 pt-2 pb-1 text-[11.5px] font-medium tracking-wide text-fg-3 uppercase">{a.label}</p>
          {categories
            .filter((c) => c.area === a.id)
            .map((c) => {
              const keys = pickable(c.lines);
              const active = c.id === cat;
              const picked = c.lines.filter((l) => selected.has(l.key));
              return (
                <div key={c.id} className={`mx-2 flex items-center gap-2.5 rounded-md pl-2 ${active ? "bg-brand-soft" : "hover:bg-hover"}`}>
                  <Tick label={`Select all ${c.label}`} {...tickState(keys, selected)} disabled={keys.length === 0} onChange={(on) => setKeys(keys, on)} />
                  <button
                    type="button"
                    aria-current={active ? "true" : undefined}
                    onClick={() => setCat(c.id)}
                    className={`flex min-w-0 flex-1 items-center gap-2 py-2 pr-2 text-left text-[13px] ${active ? "font-medium text-brand-text" : "text-fg"} ${c.lines.length === 0 && !loadingOf(c) ? "opacity-60" : ""}`}
                  >
                    {(() => {
                      const Icon = CAT_ICON[c.id];
                      return <Icon aria-hidden size={14} className="shrink-0 text-fg-3" />;
                    })()}
                    <span className="min-w-0 flex-1 truncate">{c.label}</span>
                    <span className="shrink-0 text-[12px] font-normal text-fg-3 tabular-nums">
                      {loadingOf(c) ? "…" : picked.length > 0 ? `${picked.length}/${c.lines.length}` : c.counted ? c.lines.length : c.lines.length > 0 ? formatBytes(sum(c.lines)) : "–"}
                    </span>
                  </button>
                </div>
              );
            })}
        </div>
      ))}
    </nav>
  );

  const detail = (
    <section aria-labelledby="cleanup-category" className="min-w-0">
      <header className="border-b border-line px-5 py-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="cleanup-category" className="flex items-center gap-2 text-[17px] font-normal text-fg">
            {current.label}
            {current.recommended && current.lines.length > 0 && <Badge tone="ok">Recommended</Badge>}
          </h2>
          <span className="text-[13px] text-fg-3 tabular-nums">
            {current.counted ? count(current.lines.length, "item") : current.lines.length > 0 ? `${formatBytes(sum(current.lines))} in ${count(current.lines.length, "item")}` : ""}
          </span>
        </div>
        <p className="mt-1 max-w-3xl text-[13px] text-fg-2">{current.description}</p>
        {current.warning && current.lines.length > 0 && (
          <p className="mt-2 flex gap-2 rounded border border-warn-line bg-warn-soft px-3 py-2 text-[13px] text-fg">
            <TriangleAlert aria-hidden size={16} className="mt-px shrink-0 text-warn" />
            {current.warning}
          </p>
        )}
      </header>
      {loadingOf(current) ? (
        <Loading what="Scanning" />
      ) : errorOf(current) ? (
        <p className="px-5 py-4 text-[13px] text-bad">{errorOf(current)}</p>
      ) : current.area === "docker" && d && d.docker.state !== "running" ? (
        <div className="p-5">
          <DockerNotice docker={d.docker} starting={ctx.dockerStarting} onStart={ctx.actions.startDocker} inline />
        </div>
      ) : current.lines.length === 0 ? (
        <EmptyState icon={CircleCheck} title="Nothing to clean up">
          {current.empty}
        </EmptyState>
      ) : (
        <>
          {current.filters}
          {current.groups.every((g) => g.lines.length === 0) ? (
            <EmptyState icon={CircleCheck} title="Nothing matches">
              Clear the filters to see everything in {current.label.toLowerCase()}.
            </EmptyState>
          ) : (
            <SelectTable label={current.label} columns={current.columns} groups={current.groups.filter((g) => g.lines.length > 0)} selected={selected} onSet={setKeys} />
          )}
        </>
      )}
    </section>
  );

  const summary = (() => {
    const byCat = categories.map((c) => ({ c, n: c.lines.filter((l) => selected.has(l.key)).length })).filter((x) => x.n > 0);
    return byCat.map(({ c, n }) => `${n} ${c.label.toLowerCase()}`).join(" · ");
  })();

  const reviewView = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => setMode("overview")} title="Back to the overview (Esc)">
          Overview
        </Button>
        <span className="text-[13px] text-fg-2">Tick what to remove in each category; the bar at the bottom adds it all up.</span>
        <span className="ml-auto">{freshnessNote}</span>
      </div>
      {outcome && <OutcomeCard outcome={outcome} onClose={() => setOutcome(null)} />}
      <Card className="grid lg:grid-cols-[17rem_minmax(0,1fr)]">
        {rail}
        {detail}
      </Card>
    </div>
  );

  return (
    <div className="flex min-h-full flex-col">
      {/* No page header: the cards lead, as on the Dashboard. The heading stays for screen readers. */}
      <h1 className="sr-only">{mode === "review" ? "Review and clean up" : "Cleanup"}</h1>
      <div ref={top} />
      <PageBody className="flex-1">{mode === "overview" ? overview : reviewView}</PageBody>
      {mode === "review" && (
        <div className="sticky bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur-sm">
          <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-8">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] text-fg">
                {chosen.length === 0 ? "Nothing selected" : chosenBytes > 0 ? <>Frees about <span className="font-medium">{formatBytes(chosenBytes)}</span></> : count(chosen.length, "item") + " selected"}
              </p>
              <p className="truncate text-[12.5px] text-fg-3">{chosen.length === 0 ? "Tick items, a whole category on the left, or the recommended picks." : summary}</p>
            </div>
            {recommendedKeys.some((k) => !selected.has(k)) && (
              <Button variant="ghost" onClick={() => setKeys(recommendedKeys, true)} title="Build cache, untagged images and merged branches">
                Select recommended · {formatBytes(recommendedBytes)}
              </Button>
            )}
            {chosen.length > 0 && (
              <Button variant="ghost" onClick={() => setSelected(new Set())}>
                Clear selection
              </Button>
            )}
            <Button variant="primary" disabled={chosen.length === 0} onClick={openPlan}>
              {chosen.length > 0 ? `Clean up ${count(chosen.length, "item")}` : "Clean up"}
            </Button>
          </div>
        </div>
      )}
      {plan && <ConfirmDialog plan={plan} onClose={() => setPlan(null)} onConfirm={clean} />}
    </div>
  );
}
