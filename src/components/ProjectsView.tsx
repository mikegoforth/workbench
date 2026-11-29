"use client";

import { useState, type MouseEvent } from "react";
import {
  Archive,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CircleDot,
  CirclePause,
  CirclePlay,
  CodeXml,
  Copy,
  EllipsisVertical,
  ExternalLink,
  Eye,
  EyeOff,
  FolderGit2,
  FolderOpen,
  SquareTerminal,
  UserRound,
  StickyNote,
} from "lucide-react";
import { ageShort } from "@/lib/format";
import { openFolder, openInEditor, openInTerminal } from "@/lib/openInEditor";
import { repoHostLabel } from "@/lib/repoUrl";
import { changedCount } from "@/lib/status";
import {
  Button,
  Card,
  ChecksBadge,
  Chip,
  EmptyState,
  FilterBar,
  Menu,
  PageBody,
  SortTh,
  StatusIcon,
  TABLE,
  TD,
  TextButton,
  TH,
  TR,
  type MenuLine,
} from "./ui";
import type { Ctx, Item } from "./model";
import { authorKey, byAuthor, CHIPS, inList, matchesQuery, type ChipId, type Sort, type SortKey } from "./projectQuery";
import { useAppLabels, type AppLabels } from "./usePreferences";
import { copyText, openContextMenu } from "./contextMenu";
import { askToArchive } from "./ArchiveProject";

/** Row actions shared by every table that lists projects: where to open it, then what to do with it. */
export function projectMenuItems(
  item: Item,
  ctx: Ctx,
  onError: (msg: string) => void,
  { editor, terminal, files }: AppLabels = { editor: "VS Code", terminal: "Terminal", files: "Finder" }
): MenuLine[] {
  const { project: p, state } = item;
  const a = ctx.actions;
  const items: MenuLine[] = [
    { label: `Open in ${editor}`, icon: CodeXml, onSelect: () => openInEditor(p.name, undefined, editor).catch((e: Error) => onError(e.message)) },
    { label: `Open in ${terminal}`, icon: SquareTerminal, onSelect: () => openInTerminal(p.name, terminal).catch((e: Error) => onError(e.message)) },
    { label: `Open in ${files}`, icon: FolderOpen, onSelect: () => openFolder(p.name, files).catch((e: Error) => onError(e.message)) },
    null,
  ];
  if (p.repoUrl) items.push({ label: `View on ${repoHostLabel(p.repoUrl)}`, icon: ExternalLink, href: p.repoUrl });
  if ((p.aheadBehind?.behind ?? 0) > 0) {
    items.push({ label: `Pull ${p.aheadBehind?.behind} commits`, icon: ArrowDown, onSelect: () => a.pull(p.name), disabled: ctx.pending[p.name] === "pull" });
  }
  if (state.fingerprint) {
    items.push(
      state.parked
        ? { label: "Unpark", icon: CirclePlay, onSelect: () => a.park(p.name, null) }
        : { label: "Park until it changes", icon: CirclePause, onSelect: () => a.park(p.name, state.fingerprint) }
    );
  }
  items.push(
    p.hidden
      ? { label: "Unhide", icon: Eye, onSelect: () => a.setHidden([p.name], false) }
      : { label: "Hide", icon: EyeOff, onSelect: () => a.setHidden([p.name], true) }
  );
  items.push({ label: "Archive…", icon: Archive, onSelect: () => askToArchive(p.name) });
  return items;
}

/** A project's right-click menu: open it, the ⋮ menu's actions, and copy its folder's path. */
export function projectContextLines(item: Item, ctx: Ctx, onError: (msg: string) => void, apps: AppLabels): MenuLine[] {
  const p = item.project;
  return [
    { label: "Open", icon: ArrowRight, onSelect: () => ctx.actions.open(p.name) },
    null,
    ...projectMenuItems(item, ctx, onError, apps),
    null,
    { label: "Copy Path", icon: Copy, onSelect: () => copyText(p.path) },
  ];
}

/** The table's cells: tighter than the console default, so a quiet project is one 44 px line. */
const ROW_TD = TD.replace("py-3.5", "py-2.5");
/** The ⋮ button's cell: the button is taller than a line of text, so it gets less padding. */
const MENU_TD = TD.replace("py-3.5", "py-1");

/** Click anywhere on a row that isn't a control to open the project. */
export const rowOpener = (open: () => void) => (e: MouseEvent) => {
  if ((e.target as HTMLElement).closest("a, button, input, label, [role=menu]")) return;
  open();
};

export default function ProjectsView({
  ctx,
  hidden,
  rows,
  query,
  onQuery,
  chips,
  onChip,
  sort,
  onSort,
  focusName,
  author,
  onAuthor,
}: {
  ctx: Ctx;
  /** The Hidden projects page instead of Projects. */
  hidden: boolean;
  rows: Item[];
  query: string;
  onQuery: (q: string) => void;
  chips: Set<ChipId>;
  onChip: (id: ChipId) => void;
  sort: Sort;
  onSort: (key: SortKey) => void;
  focusName: string | null;
  /** The Author filter: an authorKey, or null for anyone. */
  author: string | null;
  onAuthor: (author: string | null) => void;
}) {
  const { actions: a, overview } = ctx;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const apps = useAppLabels();

  const total = ctx.items.filter((i) => inList(i, hidden)).length;
  const base = ctx.items.filter((i) => inList(i, hidden) && matchesQuery(i, query) && byAuthor(i, author));
  // Everyone who has committed lately to a project in this list (search applies), by how many projects.
  const authors = (() => {
    const all = new Map<string, { name: string; projects: number }>();
    for (const i of ctx.items.filter((i) => inList(i, hidden) && matchesQuery(i, query))) {
      for (const a of i.project.authors ?? []) {
        const key = authorKey(a);
        const entry = all.get(key) ?? { name: a.name, projects: 0 };
        entry.projects += 1;
        all.set(key, entry);
      }
    }
    const list = [...all].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.projects - a.projects || a.name.localeCompare(b.name));
    // Menu items go by label: two people with one name get their email added.
    const named = new Map<string, number>();
    for (const a of list) named.set(a.name, (named.get(a.name) ?? 0) + 1);
    return list.map((a) => ({ ...a, label: `${a.name}${(named.get(a.name) ?? 0) > 1 ? ` <${a.key}>` : ""} · ${a.projects}` }));
  })();
  const chosenAuthor = authors.find((a) => a.key === author);
  // Only rows still on screen count as selected.
  const chosen = rows.filter((r) => selected.has(r.project.name)).map((r) => r.project.name);
  const allChosen = rows.length > 0 && chosen.length === rows.length;

  const toggle = (name: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const bulkHide = () => {
    a.setHidden(chosen, !hidden);
    setSelected(new Set());
  };

  const sortTh = (key: SortKey, label: string, className = "") => (
    <SortTh label={label} active={sort.key === key} dir={sort.dir} onSort={() => onSort(key)} className={className} />
  );

  return (
    <>
      {/* No page header: the filters lead. The heading stays for screen readers; Hidden projects says what it is in its intro. */}
      <h1 className="sr-only">{hidden ? "Hidden projects" : "Projects"}</h1>
      <PageBody>
        {hidden && (
          <p className="mb-4 text-[13.5px] text-fg-2">
            Hidden projects stay off the dashboard and the Projects list. They still show under Running while they run.
          </p>
        )}
        {error && (
          <p role="alert" className="mb-4 rounded border border-bad-line bg-bad-soft px-5 py-3 text-[13.5px] text-bad">
            {error}
          </p>
        )}
        <Card>
          <FilterBar value={query} onChange={onQuery} placeholder="Filter by name, branch, status, commit or note">
            {CHIPS.map((c) => (
              <Chip key={c.id} active={chips.has(c.id)} onClick={() => onChip(c.id)} count={base.filter(c.test).length}>
                {c.label}
              </Chip>
            ))}
            {authors.length > 0 && (
              <Menu
                label="Filter by author"
                icon={UserRound}
                variant={author ? "primary" : "secondary"}
                text={chosenAuthor?.name ?? "Author"}
                items={[
                  { label: "Anyone", checked: author === null, onSelect: () => onAuthor(null) },
                  ...authors.map((a) => ({ label: a.label, checked: a.key === author, onSelect: () => onAuthor(a.key) })),
                ]}
              />
            )}
          </FilterBar>
          {/* Ticked rows: what they are and what to do with them, right above the list. */}
          {chosen.length > 0 && (
            <div role="toolbar" aria-label="Selected projects" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-brand-soft px-5 py-1.5 text-[13px] text-brand-text">
              <span className="font-medium tabular-nums">{chosen.length} selected</span>
              <Button size="sm" variant="ghost" icon={hidden ? Eye : EyeOff} onClick={bulkHide}>
                {hidden ? "Unhide" : "Hide"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} className="ml-auto">
                Clear
              </Button>
            </div>
          )}
          <div className="relative overflow-x-auto">
            <table className={TABLE}>
              <thead>
                <tr>
                  <th scope="col" className={`${TH} w-11 pr-0 pl-4`}>
                    <input
                      type="checkbox"
                      aria-label="Select all rows"
                      checked={allChosen}
                      ref={(el) => {
                        if (el) el.indeterminate = chosen.length > 0 && !allChosen;
                      }}
                      onChange={() => setSelected(allChosen ? new Set() : new Set(rows.map((r) => r.project.name)))}
                      className="size-4 accent-brand"
                    />
                  </th>
                  <SortTh label="Status" icon={CircleDot} active={sort.key === "status"} dir={sort.dir} onSort={() => onSort("status")} className="w-10 pr-0" />
                  {sortTh("name", "Project", "w-[40%]")}
                  {sortTh("changes", "Git", "hidden sm:table-cell")}
                  <th scope="col" className={`${TH} hidden md:table-cell`}>
                    CI
                  </th>
                  {sortTh("updated", "Updated", "w-24")}
                  <th scope="col" className={`${TH} text-right`}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="border-b border-line">
                      <EmptyState icon={FolderGit2} title={total === 0 ? (hidden ? "Nothing hidden" : "No projects") : "No projects match"}>
                        {total > 0 && "Change the filter or clear the chips."}
                      </EmptyState>
                    </td>
                  </tr>
                )}
                {rows.map((item) => {
                  const { project: p, state, status } = item;
                  const isSelected = selected.has(p.name);
                  const focused = p.name === focusName;
                  const changed = changedCount(p);
                  const issues = state.reasons.filter((r) => r.severity !== "note");
                  const issueLine = [...issues.map((r) => r.label), ...(state.parked ? ["parked"] : [])].join(" · ");
                  const issueTone = state.parked ? "text-fg-3" : issues.some((r) => r.severity === "nogo") ? "text-bad" : "text-warn";
                  const ahead = p.aheadBehind?.ahead ?? 0;
                  const behind = p.aheadBehind?.behind ?? 0;
                  const ci = overview?.entries[p.name]?.github?.ci;
                  return (
                    <tr
                      key={p.name}
                      data-row={p.name}
                      onClick={rowOpener(() => a.open(p.name))}
                      onContextMenu={(e) => openContextMenu(e, `Actions for ${p.name}`, projectContextLines(item, ctx, setError, apps))}
                      className={`${TR} ${isSelected ? "bg-brand-soft hover:bg-brand-soft" : ""} ${focused ? "outline-2 -outline-offset-2 outline-brand" : ""}`}
                    >
                      <td className={`${ROW_TD} pr-0 pl-4`}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.name}`}
                          checked={isSelected}
                          onChange={() => toggle(p.name)}
                          className="size-4 accent-brand"
                        />
                      </td>
                      <td className={`${ROW_TD} w-10 pr-0`}>
                        <StatusIcon status={status} />
                      </td>
                      <td className={`${ROW_TD} max-w-0`}>
                        <span className="flex min-w-0 items-center gap-2">
                          <TextButton size="inherit" onClick={() => a.open(p.name)} title={p.name} className="min-w-0 truncate">
                            {p.name}
                          </TextButton>
                          {p.notes?.trim() && <StickyNote aria-label="Has notes" size={13} className="shrink-0 text-fg-3" />}
                        </span>
                        {issueLine && (
                          <span className={`mt-0.5 block truncate text-[12px] ${issueTone}`} title={issueLine}>
                            {issueLine}
                          </span>
                        )}
                      </td>
                      <td className={`${ROW_TD} hidden whitespace-nowrap sm:table-cell`}>
                        {p.isGitRepo ? (
                          <span className="flex items-center gap-2.5">
                            <span className="max-w-40 truncate font-mono text-[12.5px] text-fg-2" title={p.branch}>
                              {p.branch ?? "detached"}
                            </span>
                            {(ahead > 0 || behind > 0) && (
                              <span className="inline-flex items-center gap-1.5 font-medium text-warn tabular-nums">
                                {ahead > 0 && (
                                  <span className="inline-flex items-center">
                                    <ArrowUp aria-hidden size={13} strokeWidth={2.25} />
                                    {ahead}
                                    <span className="sr-only"> to push</span>
                                  </span>
                                )}
                                {behind > 0 && (
                                  <span className="inline-flex items-center">
                                    <ArrowDown aria-hidden size={13} strokeWidth={2.25} />
                                    {behind}
                                    <span className="sr-only"> to pull</span>
                                  </span>
                                )}
                              </span>
                            )}
                            {changed > 0 && <span className="text-fg-2 tabular-nums">{changed} changed</span>}
                          </span>
                        ) : (
                          <span className="text-fg-3">Not a repo</span>
                        )}
                      </td>
                      <td className={`${ROW_TD} hidden whitespace-nowrap md:table-cell`}>{ci ? <ChecksBadge state={ci} /> : null}</td>
                      <td className={`${ROW_TD} whitespace-nowrap text-fg-2 tabular-nums`} title={p.lastCommitDate ? new Date(p.lastCommitDate).toLocaleString() : undefined}>
                        {p.lastCommitDate ? ageShort(p.lastCommitDate) : "—"}
                      </td>
                      <td className={`${MENU_TD} w-12 pr-3 text-right whitespace-nowrap`}>
                        <Menu label={`Actions for ${p.name}`} icon={EllipsisVertical} items={projectMenuItems(item, ctx, setError, apps)} />
                        {ctx.errors[p.name] && (
                          <span role="alert" className="mt-1 block text-[12px] font-medium whitespace-normal text-bad">
                            {ctx.errors[p.name]}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-end gap-4 px-5 py-3 text-[12.5px] text-fg-2">
            <span className="tabular-nums">
              {rows.length === 0 ? 0 : 1} – {rows.length} of {rows.length}
              {rows.length !== total && <span className="text-fg-3"> · filtered from {total}</span>}
            </span>
          </div>
        </Card>
      </PageBody>
    </>
  );
}
