"use client";

import { useEffect, useState } from "react";
import { Archive, ArchiveRestore, BrushCleaning, CircleCheck, EllipsisVertical, LoaderCircle, RefreshCw, Trash2, TriangleAlert, X } from "lucide-react";
import { formatBytes, plural, timeAgo } from "@/lib/format";
import type { ArchiveList, ArchivedProject, CleanupResult } from "@/lib/types";
import { Button, Card, Dialog, EmptyState, FilterBar, Menu, PageBody, TABLE, TD, TH, TitleBar } from "./ui";
import { openContextMenu } from "./contextMenu";
import type { Ctx } from "./model";
import { forgetCleanupSummary } from "./useCleanupSummary";

/*
 * Archived: the projects Cleanup archived, one .tar.gz each in .archived/ in
 * the projects folder (lib/archive.ts). Restore puts one back where it was,
 * notes and todos included; Delete removes the archive for good, after a
 * confirmation. Everything else about archiving happens on Cleanup.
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
  const shown = q ? archives.filter((a) => `${a.project} ${a.file} ${a.from ?? ""}`.toLowerCase().includes(q)) : archives;
  const total = archives.reduce((n, a) => n + a.bytes, 0);

  return (
    <>
      <TitleBar
        title="Archived"
        status={list && archives.length > 0 ? <span className="text-[13px] text-fg-3">{`${plural(archives.length, "project")} · ${formatBytes(total)}`}</span> : undefined}
        subtitle={list ? `Projects archived from Cleanup, one compressed file each in ${list.dir}` : "Projects archived from Cleanup"}
        actions={
          <>
            <Button variant="ghost" icon={BrushCleaning} onClick={() => ctx.actions.go("cleanup")}>
              Cleanup
            </Button>
            <Button variant="ghost" icon={RefreshCw} spin={loading} disabled={loading} onClick={refresh}>
              Refresh
            </Button>
          </>
        }
      />
      <PageBody>
        <Card>
          {notice && (
            <div role="status" className={`flex items-center gap-2.5 border-b px-5 py-3 text-[13px] ${notice.tone === "ok" ? "border-line bg-ok-soft" : "border-bad-line bg-bad-soft"}`}>
              {notice.tone === "ok" ? <CircleCheck aria-hidden size={17} className="shrink-0 text-ok" /> : <TriangleAlert aria-hidden size={17} className="shrink-0 text-bad" />}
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
          {!list ? (
            error ? (
              <p className="px-5 py-4 text-[13px] text-bad">{error}</p>
            ) : (
              <p className="flex items-center gap-2 px-5 py-5 text-[13px] text-fg-3">
                <LoaderCircle aria-hidden size={16} className="animate-spin" />
                Loading…
              </p>
            )
          ) : archives.length === 0 ? (
            <EmptyState icon={Archive} title="Nothing archived">
              Archive stale projects from Cleanup: each is kept here as one compressed file, with its history and uncommitted work, and can be restored any time.
              <div className="mt-3">
                <Button variant="secondary" size="sm" icon={BrushCleaning} onClick={() => ctx.actions.go("cleanup")}>
                  Go to Cleanup
                </Button>
              </div>
            </EmptyState>
          ) : (
            <>
              <FilterBar value={query} onChange={setQuery} placeholder="Filter by project or folder" />
              <div className="overflow-x-auto">
                <table className={TABLE}>
                  <thead>
                    <tr>
                      <th scope="col" className={`${TH} pl-5`}>
                        Project
                      </th>
                      <th scope="col" className={TH}>
                        Was in
                      </th>
                      <th scope="col" className={`${TH} text-right`}>
                        Size
                      </th>
                      <th scope="col" className={TH}>
                        Archived
                      </th>
                      <th scope="col" className={`${TH} w-px`}>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.length === 0 && (
                      <tr>
                        <td colSpan={5} className={`${TD} text-center text-fg-3`}>
                          No archives match.
                        </td>
                      </tr>
                    )}
                    {shown.map((a) => (
                      <tr
                        key={a.file}
                        className="transition-colors hover:bg-hover"
                        onContextMenu={(e) =>
                          openContextMenu(e, `Actions for ${a.project}`, [
                            { label: "Restore", icon: ArchiveRestore, onSelect: () => restore(a), disabled: !!busy },
                            null,
                            { label: "Delete Archive…", icon: Trash2, danger: true, onSelect: () => setConfirm(a) },
                          ])
                        }
                      >
                        <td className={`${TD} pl-5`}>
                          <span className="block text-[13.5px] font-medium text-fg">{a.project}</span>
                          <span className="block font-mono text-[12px] text-fg-3">{a.file}</span>
                        </td>
                        <td className={`${TD} text-fg-2`}>{a.from ?? "–"}</td>
                        <td className={`${TD} text-right text-fg tabular-nums`}>{formatBytes(a.bytes)}</td>
                        <td className={`${TD} whitespace-nowrap text-fg-2`} title={new Date(a.archivedAt).toLocaleString()}>
                          {timeAgo(a.archivedAt)}
                        </td>
                        <td className={`${TD} pr-3`}>
                          <span className="flex items-center justify-end gap-1">
                            <Button size="sm" variant="secondary" icon={busy === a.file ? LoaderCircle : ArchiveRestore} spin={busy === a.file} disabled={!!busy} onClick={() => restore(a)}>
                              {busy === a.file ? "Restoring…" : "Restore"}
                            </Button>
                            <Menu label={`Actions for ${a.project}`} icon={EllipsisVertical} items={[{ label: "Delete archive…", icon: Trash2, danger: true, onSelect: () => setConfirm(a) }]} />
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </PageBody>
      {confirm && <DeleteDialog archive={confirm} onClose={() => setConfirm(null)} onDelete={() => remove(confirm)} />}
    </>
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
