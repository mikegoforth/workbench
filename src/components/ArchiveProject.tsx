"use client";

import { useEffect, useState } from "react";
import { Archive, CircleCheck, LoaderCircle } from "lucide-react";
import type { ArchiveList, CleanupResult } from "@/lib/types";
import { Button, Dialog } from "./ui";
import type { Ctx } from "./model";
import { forgetCleanupSummary } from "./useCleanupSummary";

/*
 * Archiving one project from anywhere (its ⋮ menu, its right-click menu, its
 * page): askToArchive(name) opens a confirmation that says what's kept and
 * where it goes; <ArchiveHost />, mounted once in Dashboard, shows it and
 * does the archiving through /api/cleanup (lib/archive.ts).
 */

interface Ask {
  project: string;
  /** Leave the project's page afterwards (it's archived from there). */
  leave: boolean;
}

let show: ((ask: Ask) => void) | null = null;

/** Ask to archive `project`, with a confirmation first. */
export function askToArchive(project: string, { leave = false } = {}) {
  show?.({ project, leave });
}

type Phase = { kind: "ask" } | { kind: "busy" } | { kind: "done"; where: string } | { kind: "failed"; error: string };

export function ArchiveHost({ ctx }: { ctx: Ctx }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "ask" });

  useEffect(() => {
    show = (next) => {
      setAsk(next);
      setPhase({ kind: "ask" });
    };
    return () => {
      show = null;
    };
  }, []);

  if (!ask) return null;
  const { project, leave } = ask;

  const close = () => {
    if (phase.kind === "busy") return;
    setAsk(null);
    if (phase.kind === "done" && leave) ctx.actions.go("projects");
  };

  const archive = async () => {
    setPhase({ kind: "busy" });
    try {
      const res = await fetch("/api/cleanup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ section: "archive", projects: [project] }) });
      const body = (await res.json().catch(() => null)) as { result?: CleanupResult; data?: ArchiveList; error?: string } | null;
      if (!res.ok || !body?.result) throw new Error(body?.error ?? `Request failed (${res.status})`);
      if (body.result.failed.length > 0) throw new Error(body.result.failed[0].error);
      const file = body.data?.archives.find((a) => a.project === project)?.file;
      setPhase({ kind: "done", where: body.data && file ? `${body.data.dir}/${file}` : "Archived" });
      forgetCleanupSummary();
      ctx.actions.rescan();
    } catch (e) {
      setPhase({ kind: "failed", error: (e as Error).message });
    }
  };

  return (
    <Dialog labelledBy="archive-project-title" describedBy="archive-project-text" onClose={close} className="max-w-md">
      <header className="flex items-center gap-3 border-b border-line px-6 pt-5 pb-4">
        {phase.kind === "done" ? <CircleCheck aria-hidden size={20} className="text-ok" /> : <Archive aria-hidden size={20} className="text-fg-3" />}
        <h2 id="archive-project-title" className="text-[18px] font-normal text-fg">
          {phase.kind === "done" ? `Archived ${project}` : `Archive ${project}?`}
        </h2>
      </header>
      <div id="archive-project-text" className="space-y-2 px-6 py-4 text-[13.5px] text-fg-2">
        {phase.kind === "done" ? (
          <p>
            It&apos;s in <span className="font-mono text-[12.5px] break-all text-fg">{phase.where}</span>, and its folder is gone. Restore it from Archived any time.
          </p>
        ) : (
          <>
            <p>Workbench packs it into one compressed file in the .archived folder of your projects folder, with its git history, uncommitted work and .env files.</p>
            <p>What it can make again (node_modules, build output, caches) is left out. The archive is read back and checked before the folder is removed, and Archived can restore it any time.</p>
          </>
        )}
        {phase.kind === "failed" && (
          <p role="alert" className="rounded border border-bad-line bg-bad-soft px-3 py-2 text-fg">
            {phase.error}
          </p>
        )}
      </div>
      <footer className="flex justify-end gap-2 border-t border-line px-6 py-4">
        {phase.kind === "done" ? (
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setAsk(null);
                ctx.actions.go("archived");
              }}
            >
              Show in Archived
            </Button>
            <Button variant="primary" onClick={close}>
              Done
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={close} disabled={phase.kind === "busy"}>
              Cancel
            </Button>
            <Button variant="primary" icon={phase.kind === "busy" ? LoaderCircle : Archive} spin={phase.kind === "busy"} disabled={phase.kind === "busy"} onClick={archive}>
              {phase.kind === "busy" ? "Archiving…" : phase.kind === "failed" ? "Try again" : "Archive"}
            </Button>
          </>
        )}
      </footer>
    </Dialog>
  );
}
