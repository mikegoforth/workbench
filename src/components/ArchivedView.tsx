"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, BrushCleaning, CircleCheck, LoaderCircle, Trash2, TriangleAlert, X } from "lucide-react";
import { formatBytes, timeAgo } from "@/lib/format";
import type { ArchiveList, ArchivedProject, CleanupResult } from "@/lib/types";
import { SearchField } from "@heroui/react";
import { Button, Dialog, Segmented } from "./ui";
import { openContextMenu } from "./contextMenu";
import type { Ctx } from "./model";
import { forgetCleanupSummary } from "./useCleanupSummary";
import { useRefresh } from "./useRefresh";

/*
 * Archived: the projects Cleanup archived, one .tar.gz each in .archived/ in
 * the projects folder (lib/archive.ts), shown the way a file manager shows
 * files, with no page header: a toolbar (the folder's path, Restore and Delete
 * for the selection, sorting by name, size, date or path, and search), a grid
 * of zipped folders, each with its name, size and age under it, and a status
 * bar. Click one to select it, double-click or press Enter to restore it,
 * right-click for both; arrow keys move the selection.
 * Restoring and deleting both ask first: Restore puts the project back where
 * it was, notes and todos included; Delete removes the archive for good.
 */

async function getJSON<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
  return body as T;
}

const post = (body: object) =>
  getJSON<{ result: CleanupResult; data: ArchiveList }>("/api/cleanup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

interface Notice {
  tone: "ok" | "bad";
  text: string;
  /** A project that's back, to open. */
  open?: string;
}

export default function ArchivedView({ ctx }: { ctx: Ctx }) {
  const [list, setList] = useState<ArchiveList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirm, setConfirm] = useState<ArchivedProject | null>(null);
  /** The selected archive's file name, as in a file manager. */
  const [selected, setSelected] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  /** Asking to restore one (every way of restoring asks first). */
  const [restoreAsk, setRestoreAsk] = useState<ArchivedProject | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "date", dir: "desc" });

  useEffect(() => {
    getJSON<ArchiveList>("/api/cleanup?section=archived")
      .then((data) => {
        setList(data);
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [reload]);

  const refresh = () => {
    setLoading(true);
    setReload((n) => n + 1);
  };
  // The top bar's refresh lists them again.
  useRefresh(refresh);

  const restore = (a: ArchivedProject) => {
    setBusy(a.file);
    setNotice(null);
    post({ section: "restore", files: [a.file] })
      .then(({ result, data }) => {
        setList(data);
        forgetCleanupSummary();
        if (result.failed.length > 0) setNotice({ tone: "bad", text: result.failed[0].error });
        else {
          setNotice({ tone: "ok", text: `${a.project} is back in your projects.`, open: a.project });
          ctx.actions.rescan();
        }
      })
      .catch((e: Error) => setNotice({ tone: "bad", text: e.message }))
      .finally(() => setBusy(null));
  };

  const remove = (a: ArchivedProject) =>
    post({ section: "archived", files: [a.file] })
      .then(({ result, data }) => {
        setList(data);
        forgetCleanupSummary();
        setNotice(result.failed.length > 0 ? { tone: "bad", text: result.failed[0].error } : { tone: "ok", text: `Deleted the archive of ${a.project}.` });
      })
      .catch((e: Error) => setNotice({ tone: "bad", text: e.message }))
      .finally(() => setConfirm(null));

  const archives = list?.archives ?? [];
  const q = query.trim().toLowerCase();
  const sign = sort.dir === "asc" ? 1 : -1;
  const shown = (q ? archives.filter((a) => `${a.project} ${a.file} ${a.from ?? ""}`.toLowerCase().includes(q)) : archives).toSorted((a, b) => {
    const by =
      sort.key === "name"
        ? a.project.localeCompare(b.project)
        : sort.key === "size"
          ? a.bytes - b.bytes
          : sort.key === "path"
            ? (a.from ?? "").localeCompare(b.from ?? "")
            : a.archivedAt.localeCompare(b.archivedAt);
    return sign * by || a.project.localeCompare(b.project);
  });
  const current = shown.find((a) => a.file === selected) ?? null;

  // Like a file manager: arrows move the selection (up and down by a row), Enter asks to restore, Delete asks to delete.
  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = shown.findIndex((a) => a.file === current?.file);
    const columns = grid.current ? getComputedStyle(grid.current).gridTemplateColumns.split(" ").length : 1;
    const step = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns } as Record<string, number>)[e.key];
    if (step !== undefined) {
      e.preventDefault();
      const next = shown[i < 0 ? 0 : Math.max(0, Math.min(shown.length - 1, i + step))];
      setSelected(next.file);
      grid.current?.querySelector<HTMLElement>(`[data-file="${CSS.escape(next.file)}"]`)?.focus();
    } else if (e.key === "Enter" && current && !busy) {
      e.preventDefault();
      setRestoreAsk(current);
    } else if ((e.key === "Delete" || e.key === "Backspace") && current) {
      e.preventDefault();
      setConfirm(current);
    }
  };
  const total = archives.reduce((n, a) => n + a.bytes, 0);
  /** A new sort key starts the way people usually want it: A–Z for words, biggest and newest first for numbers. */
  const sortBy = (key: SortKey) => setSort({ key, dir: key === "name" || key === "path" ? "asc" : "desc" });

  const plain = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

  return (
    <div className="flex min-h-full flex-col">
      {/* No page header: a file manager's toolbar, the folder's contents, and a status bar. */}
      <h1 className="sr-only">Archived</h1>
      <div className="sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-surface/95 px-4 py-2 backdrop-blur-sm sm:px-6">
        <span className="flex min-w-0 items-center gap-2 text-[13.5px]">
          <Archive aria-hidden size={16} strokeWidth={2} className="shrink-0 text-fg-3" />
          <span className="font-medium text-fg">Archived</span>
          {list && <span className="truncate font-mono text-[12px] text-fg-3">{list.dir}</span>}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          {current && (
            <>
              <Button size="sm" icon={busy === current.file ? LoaderCircle : ArchiveRestore} spin={busy === current.file} disabled={!!busy} onClick={() => setRestoreAsk(current)}>
                {busy === current.file ? "Restoring…" : "Restore…"}
              </Button>
              <Button size="sm" variant="plain" icon={Trash2} disabled={!!busy} onClick={() => setConfirm(current)} aria-label="Delete archive…" title="Delete archive…" />
              <span aria-hidden className="mx-1 h-5 w-px bg-line" />
            </>
          )}
          <Segmented label="Sort by" value={sort.key} onChange={sortBy} items={SORTS} />
          <Button
            size="sm"
            variant="plain"
            icon={sort.dir === "asc" ? ArrowUp : ArrowDown}
            aria-label={sort.dir === "asc" ? "Ascending" : "Descending"}
            title={sort.dir === "asc" ? "Ascending: click for descending" : "Descending: click for ascending"}
            onClick={() => setSort((x) => ({ ...x, dir: x.dir === "asc" ? "desc" : "asc" }))}
          />
          {/* A clear button of its own, inside the field, whenever there's text (Esc clears too). */}
          <span className="relative">
            <SearchField aria-label="Search archives" value={query} onChange={setQuery} variant="secondary" className="w-52">
              <SearchField.Group>
                <SearchField.SearchIcon />
                <SearchField.Input placeholder="Search" className="pr-7" />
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
        </span>
      </div>

      {notice && (
        <div role="status" className={`flex items-center gap-2.5 border-b px-4 py-2 text-[13px] sm:px-6 ${notice.tone === "ok" ? "border-line bg-ok-soft" : "border-bad-line bg-bad-soft"}`}>
          {notice.tone === "ok" ? <CircleCheck aria-hidden size={16} className="shrink-0 text-ok" /> : <TriangleAlert aria-hidden size={16} className="shrink-0 text-bad" />}
          <p className="min-w-0 flex-1 text-fg">
            {notice.text}
            {notice.open && (
              <>
                {" "}
                <button type="button" onClick={() => ctx.actions.open(notice.open!)} className="text-brand-text hover:underline">
                  Open it
                </button>
              </>
            )}
          </p>
          <Button variant="plain" size="sm" icon={X} onClick={() => setNotice(null)} aria-label="Dismiss" className="-my-1 -mr-2" />
        </div>
      )}

      {/* The folder's contents, on the page's dotted backdrop. A click on empty space clears the selection. */}
      <div
        className="flex-1 px-4 py-5 sm:px-6"
        onClick={(e) => {
          if (e.target === e.currentTarget) setSelected(null);
        }}
      >
        {!list ? (
          error ? (
            <p className="text-[13px] text-bad">{error}</p>
          ) : (
            <p className="flex items-center gap-2 text-[13px] text-fg-3">
              <LoaderCircle aria-hidden size={16} className="animate-spin" />
              Loading…
            </p>
          )
        ) : archives.length === 0 ? (
          <div className="mx-auto mt-16 max-w-sm text-center">
            <ZipFolder className="mx-auto h-16 w-20 text-fg-3" />
            <p className="mt-3 text-[14px] font-medium text-fg">This folder is empty</p>
            <p className="mt-1 text-[13px] text-fg-3">Archive a project from its ⋮ menu, or stale projects from Cleanup. Each is kept here as one compressed file, with its history and uncommitted work, and can be restored any time.</p>
            <Button className="mt-3" variant="secondary" size="sm" icon={BrushCleaning} onClick={() => ctx.actions.go("cleanup")}>
              Go to Cleanup
            </Button>
          </div>
        ) : shown.length === 0 ? (
          <p className="mt-10 text-center text-[13px] text-fg-3">No archives match “{query}”.</p>
        ) : (
          <div
            ref={grid}
            role="listbox"
            aria-label="Archived projects"
            aria-busy={loading}
            onKeyDown={onGridKey}
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelected(null);
            }}
            className={`grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2 transition-opacity ${loading ? "opacity-60" : ""}`}
          >
            {shown.map((a, i) => {
              const on = a.file === current?.file;
              return (
                <div
                  key={a.file}
                  role="option"
                  aria-selected={on}
                  data-file={a.file}
                  tabIndex={on || (!current && i === 0) ? 0 : -1}
                  title={`${a.file}${a.from ? ` · from ${a.from}` : ""} · archived ${new Date(a.archivedAt).toLocaleString()}`}
                  onClick={() => setSelected(a.file)}
                  onDoubleClick={() => !busy && setRestoreAsk(a)}
                  onContextMenu={(e) => {
                    setSelected(a.file);
                    openContextMenu(e, `Actions for ${a.project}`, [
                      { label: "Restore…", icon: ArchiveRestore, onSelect: () => setRestoreAsk(a), disabled: !!busy },
                      null,
                      { label: "Delete Archive…", icon: Trash2, danger: true, onSelect: () => setConfirm(a) },
                    ]);
                  }}
                  className={`flex cursor-default flex-col items-center rounded-lg border px-2 pt-4 pb-3 text-center outline-none select-none transition-colors focus-visible:ring-2 focus-visible:ring-brand ${on ? "border-brand/40 bg-brand-soft" : "border-transparent hover:border-line hover:bg-surface"}`}
                >
                  <span className="relative">
                    <ZipFolder className="h-14 w-16 text-brand-text" />
                    {busy === a.file && <LoaderCircle aria-label="Restoring" size={20} className="absolute right-0 bottom-0 animate-spin rounded-full bg-surface text-brand-text" />}
                  </span>
                  <span className={`mt-2 line-clamp-2 w-full text-[13px] font-medium wrap-break-word ${on ? "text-brand-text" : "text-fg"}`}>{a.project}</span>
                  <span className="mt-0.5 text-[12px] whitespace-nowrap text-fg-3 tabular-nums">
                    {formatBytes(a.bytes)} · {timeAgo(a.archivedAt)}
                  </span>
                  {a.from && <span className="mt-0.5 w-full truncate text-[11.5px] text-fg-3">{a.from}</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* The status bar: what's here, or what's selected. */}
      {list && archives.length > 0 && (
        <div className="sticky bottom-0 z-10 flex items-center gap-4 border-t border-line bg-surface/95 px-4 py-1.5 text-[12.5px] text-fg-3 backdrop-blur-sm sm:px-6">
          <span className="tabular-nums">
            {shown.length === archives.length ? plain(archives.length) : `${shown.length} of ${plain(archives.length)}`}, {formatBytes(total)}
          </span>
          {current && (
            <span className="ml-auto min-w-0 truncate">
              <span className="text-fg">{current.project}</span> · {formatBytes(current.bytes)} · archived {timeAgo(current.archivedAt)}
              {current.from ? ` from ${current.from}` : ""}
            </span>
          )}
        </div>
      )}
      {confirm && <DeleteDialog archive={confirm} onClose={() => setConfirm(null)} onDelete={() => remove(confirm)} />}
      {restoreAsk && (
        <RestoreDialog
          archive={restoreAsk}
          onClose={() => setRestoreAsk(null)}
          onRestore={() => {
            const a = restoreAsk;
            setRestoreAsk(null);
            restore(a);
          }}
        />
      )}
    </div>
  );
}

type SortKey = "name" | "size" | "date" | "path";
const SORTS: { id: SortKey; label: string }[] = [
  { id: "name", label: "Name" },
  { id: "size", label: "Size" },
  { id: "date", label: "Date" },
  { id: "path", label: "Path" },
];

/** Restoring asks first, so a stray double-click can't put a project back. */
function RestoreDialog({ archive, onClose, onRestore }: { archive: ArchivedProject; onClose: () => void; onRestore: () => void }) {
  return (
    <Dialog labelledBy="archive-restore-title" describedBy="archive-restore-text" onClose={onClose} className="max-w-md">
      <header className="flex items-center gap-3 border-b border-line px-6 pt-5 pb-4">
        <ArchiveRestore aria-hidden size={20} className="text-fg-3" />
        <h2 id="archive-restore-title" className="text-[18px] font-normal text-fg">
          Restore {archive.project}?
        </h2>
      </header>
      <p id="archive-restore-text" className="px-6 py-4 text-[13.5px] text-fg-2">
        It goes back to <span className="font-mono text-[12.5px] break-all text-fg">{archive.from ?? "your projects folder"}</span>, with its notes and todos, and this archive is removed. To archive it again later, use
        Archive… in its ⋮ menu.
      </p>
      <footer className="flex justify-end gap-2 border-t border-line px-6 py-4">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" icon={ArchiveRestore} onClick={onRestore} autoFocus>
          Restore
        </Button>
      </footer>
    </Dialog>
  );
}

function DeleteDialog({ archive, onClose, onDelete }: { archive: ArchivedProject; onClose: () => void; onDelete: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog labelledBy="archive-delete-title" describedBy="archive-delete-text" onClose={busy ? () => {} : onClose} className="max-w-md">
      <header className="border-b border-line px-6 pt-5 pb-4">
        <h2 id="archive-delete-title" className="text-[18px] font-normal text-fg">
          Delete the archive of {archive.project}?
        </h2>
      </header>
      <p id="archive-delete-text" className="px-6 py-4 text-[13.5px] text-fg-2">
        This deletes <span className="font-mono text-[12.5px] text-fg">{archive.file}</span> ({formatBytes(archive.bytes)}) for good. It&apos;s the only copy Workbench made of the project, so anything not pushed to a remote goes with it.
      </p>
      <footer className="flex justify-end gap-2 border-t border-line px-6 py-4">
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="danger"
          icon={busy ? LoaderCircle : Trash2}
          spin={busy}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onDelete();
          }}
        >
          Delete archive
        </Button>
      </footer>
    </Dialog>
  );
}

/** A zipped folder, as file managers draw an archive: a folder with a zipper and its pull, in the theme's accent. */
function ZipFolder({ className = "" }: { className?: string }) {
  const teeth = Array.from({ length: 6 }, (_, i) => i);
  return (
    <svg aria-hidden viewBox="0 0 64 56" className={className} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
      {/* The folder: its tab, then the body. */}
      <path d="M5 11a4 4 0 0 1 4-4h14l5 5h27a4 4 0 0 1 4 4v31a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill="var(--color-brand-soft)" />
      <path d="M5 18h54" strokeOpacity={0.45} />
      {/* The zipper's teeth, alternating either side of the middle, then its pull. */}
      {teeth.map((i) => (
        <rect key={i} x={i % 2 === 0 ? 28.5 : 32} y={13 + i * 3.4} width={3.5} height={2.2} rx={0.6} fill="currentColor" stroke="none" />
      ))}
      <rect x={28.5} y={34} width={7} height={9} rx={2} fill="var(--color-surface)" />
      <path d="M32 37v3" />
    </svg>
  );
}
