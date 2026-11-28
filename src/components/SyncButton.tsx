"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { ArrowUp, Code, GitBranch, LoaderCircle, SquareTerminal, Undo2 } from "lucide-react";
import { plural } from "@/lib/format";
import { openInEditor, openInTerminal } from "@/lib/openInEditor";
import type { CommitLine, ProjectInfo, UpstreamCompare } from "@/lib/types";
import { Button } from "./ui";
import { useAppLabels } from "./usePreferences";

/*
 * Rebase a diverged branch onto its upstream, or push unpushed commits. Each
 * opens a preview first (what comes in, what goes out), runs only when you
 * confirm, and after a rebase offers Undo for a while. The server refuses
 * with uncommitted changes, backs out of a rebase that stops, and never
 * force-pushes; this explains what it did.
 */

/** How long Undo stays offered after a rebase. */
const UNDO_MS = 15 * 60_000;

// The last rebase per project, so the Push button that replaces Rebase can offer Undo.
type Undo = { before: string; after: string; at: number };
const undos = new Map<string, Undo>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const freshUndo = (project: string): Undo | null => {
  const u = undos.get(project);
  return u && Date.now() - u.at < UNDO_MS ? u : null;
};

async function postGit(project: string, body: object): Promise<{ project: ProjectInfo; before?: string; after?: string }> {
  const res = await fetch("/api/git", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectName: project, ...body }) });
  const json = (await res.json().catch(() => null)) as { error?: string; project?: ProjectInfo; before?: string; after?: string } | null;
  if (!res.ok || !json?.project) throw new Error(json?.error ?? "Git didn't answer");
  return json as { project: ProjectInfo; before?: string; after?: string };
}

/** `quiet`: a blue text button rather than a tinted one, for lists where it's one of many. */
export default function SyncButton({ project, kind, onDone, quiet = false }: { project: string; kind: "rebase" | "push"; onDone: (p: ProjectInfo) => void; quiet?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const apps = useAppLabels();
  const [compare, setCompare] = useState<UpstreamCompare | null>(null);
  const [busy, setBusy] = useState<"loading" | "run" | "undo" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undoError, setUndoError] = useState<string | null>(null);
  const undo = useSyncExternalStore(subscribe, () => freshUndo(project), () => null);

  const open = async () => {
    setError(null);
    setCompare(null);
    dialog.current?.showModal();
    setBusy("loading");
    try {
      const res = await fetch(`/api/git?project=${encodeURIComponent(project)}&view=compare`);
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? "Couldn't compare with the remote");
      setCompare(body as UpstreamCompare);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const confirm = async () => {
    setBusy("run");
    setError(null);
    try {
      const result = await postGit(project, { action: kind });
      if (kind === "rebase" && result.before && result.after) undos.set(project, { before: result.before, after: result.after, at: Date.now() });
      else undos.delete(project);
      emit();
      onDone(result.project);
      dialog.current?.close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const runUndo = async () => {
    if (!undo) return;
    setBusy("undo");
    setUndoError(null);
    try {
      const result = await postGit(project, { action: "undo", before: undo.before, after: undo.after });
      undos.delete(project);
      emit();
      onDone(result.project);
    } catch (e) {
      setUndoError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const target = compare?.upstream ?? (compare?.branch ? `origin/${compare.branch}` : "the remote");
  const conflicts = !!error && /conflicts in/.test(error);
  const canRun = !!compare && (kind === "rebase" ? compare.outgoingCount > 0 && compare.incomingCount > 0 : compare.outgoingCount > 0);
  const titleId = `sync-${kind}-${project}`;

  return (
    <>
      {kind === "push" && undo && (
        <Button size="sm" variant="ghost" icon={busy === "undo" ? LoaderCircle : Undo2} spin={busy === "undo"} disabled={!!busy} onClick={runUndo} title="Put the branch back where it was before the rebase">
          Undo rebase
        </Button>
      )}
      <Button size="sm" variant={quiet ? "ghost" : undefined} icon={kind === "rebase" ? GitBranch : ArrowUp} onClick={open} disabled={!!busy} title={kind === "rebase" ? "Preview, then replay your commits on top of the remote's" : "Preview, then push (never forced)"}>
        {kind === "rebase" ? "Rebase…" : "Push…"}
      </Button>
      {undoError && (
        <span role="alert" className="basis-full text-right text-[12px] font-medium text-bad">
          {undoError}
        </span>
      )}

      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[min(560px,calc(100vw-32px))] rounded-2xl border border-line bg-surface p-0 text-left text-fg shadow-xl backdrop:bg-black/40"
      >
        <div className="flex flex-col gap-4 p-5">
          <h2 id={titleId} className="text-[18px] leading-snug font-normal">
            {kind === "rebase" ? (
              <>
                Rebase <span className="font-medium">{project}</span> onto <span className="font-mono text-[16px]">{target}</span>
              </>
            ) : (
              <>
                Push <span className="font-medium">{project}</span> to <span className="font-mono text-[16px]">{target}</span>
                {compare && !compare.upstream && <span className="text-fg-2"> (a new branch there)</span>}
              </>
            )}
          </h2>

          {busy === "loading" && <p className="text-[13.5px] text-fg-2">Comparing with the remote…</p>}

          {compare && kind === "rebase" && (
            <>
              <Commits title={`${plural(compare.incomingCount, "commit")} new on ${target}`} commits={compare.incoming} total={compare.incomingCount} />
              <Commits title={`${plural(compare.outgoingCount, "commit")} of yours, replayed on top`} commits={compare.outgoing} total={compare.outgoingCount} />
              <p className="text-[13px] leading-relaxed text-fg-2">
                Your {compare.outgoingCount === 1 ? "commit gets a new ID" : "commits get new IDs"}; nothing on {target} changes. If anything conflicts, Workbench backs out and the branch stays exactly as it is.
                Afterwards you can push, or undo the rebase.
              </p>
            </>
          )}
          {compare && kind === "push" && (
            <>
              <Commits title={`${plural(compare.outgoingCount, "commit")} to push`} commits={compare.outgoing} total={compare.outgoingCount} />
              {compare.incomingCount > 0 && (
                <p className="rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-fg">
                  {target} has {plural(compare.incomingCount, "commit")} you don&apos;t have yet, so the push would be rejected. Rebase first.
                </p>
              )}
              <p className="text-[13px] leading-relaxed text-fg-2">Never forced: if the remote has moved on, the push is refused and nothing there changes.</p>
            </>
          )}

          {error && (
            <div role="alert" className="flex flex-col gap-2 rounded-lg bg-bad-soft px-3 py-2.5 text-[13px] leading-snug text-fg">
              {error}
              {conflicts && (
                <span className="flex flex-wrap gap-1">
                  <Button size="sm" icon={Code} onClick={() => openInEditor(project, undefined, apps.editor).catch(() => {})}>
                    Open in {apps.editor}
                  </Button>
                  <Button size="sm" icon={SquareTerminal} onClick={() => openInTerminal(project, apps.terminal).catch(() => {})}>
                    {apps.terminal}
                  </Button>
                </span>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => dialog.current?.close()}>
              {error ? "Close" : "Cancel"}
            </Button>
            <Button variant="primary" icon={busy === "run" ? LoaderCircle : undefined} spin={busy === "run"} disabled={!canRun || !!busy} onClick={confirm}>
              {kind === "rebase" ? (busy === "run" ? "Rebasing" : "Rebase") : busy === "run" ? "Pushing" : `Push ${compare ? plural(compare.outgoingCount, "commit") : ""}`.trim()}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}

function Commits({ title, commits, total }: { title: string; commits: CommitLine[]; total: number }) {
  return (
    <section>
      <h3 className="text-[12px] font-medium tracking-[0.05em] text-fg-2 uppercase">{title}</h3>
      {total === 0 ? (
        <p className="mt-1 text-[13px] text-fg-3">None</p>
      ) : (
        <ul className="mt-1.5 max-h-44 divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {commits.map((c) => (
            <li key={c.hash} className="flex items-baseline gap-2.5 px-3 py-1.5 text-[12.5px]">
              <span className="shrink-0 font-mono text-fg-3">{c.hash}</span>
              <span className="min-w-0 flex-1 truncate" title={c.subject}>
                {c.subject}
              </span>
              <span className="shrink-0 text-fg-3">{c.author}</span>
            </li>
          ))}
          {total > commits.length && <li className="px-3 py-1.5 text-[12px] text-fg-3">and {total - commits.length} more</li>}
        </ul>
      )}
    </section>
  );
}
