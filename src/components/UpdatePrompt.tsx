"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, RotateCw, X } from "lucide-react";
import { formatReleaseDate } from "@/lib/releaseNotes";
import type { UpdateStatus, WorkbenchDesktop } from "../../electron/updateTypes";
import { Button, Dialog, LinkButton } from "./ui";
import { previewDesktop } from "./updatePreview";
import { ReleaseChanges } from "./WhatsNew";

declare global {
  interface Window {
    /** Set by the desktop app's preload script; absent in a browser. */
    workbench?: WorkbenchDesktop;
  }
}

type Offer = Exclude<UpdateStatus, { state: "idle" }>;

// The last version the dialog opened for by itself, so each version asks once.
const PROMPTED_KEY = "workbench-update-prompted";

function promptedFor(): string | null {
  try {
    return localStorage.getItem(PROMPTED_KEY);
  } catch {
    return null;
  }
}

function markPrompted(version: string) {
  try {
    localStorage.setItem(PROMPTED_KEY, version);
  } catch {
    // Storage blocked: it asks again next launch.
  }
}

/**
 * Updates in the desktop app, in the status bar: a button while a new version
 * downloads or waits, and a dialog with that version's notes and what to do.
 * The dialog opens by itself once per version, when there's something to do
 * (it's downloaded, or this build can't install it and links to it). Later
 * closes it; the status bar button brings it back. Nothing in a browser.
 */
export default function UpdatePrompt() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [open, setOpen] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const desktop = window.workbench ?? previewDesktop();
    if (!desktop) return;
    const preview = !window.workbench;
    let live = true;
    const receive = (next: UpdateStatus) => {
      if (!live) return;
      setStatus(next);
      if ((next.state === "ready" || next.state === "manual") && (preview || next.preview || promptedFor() !== next.version)) {
        markPrompted(next.version);
        returnFocus.current = document.activeElement as HTMLElement | null;
        setOpen(true);
      }
    };
    desktop.getUpdate().then(receive);
    const unsubscribe = desktop.onUpdate(receive);
    return () => {
      live = false;
      unsubscribe();
    };
  }, []);

  if (!status || status.state === "idle") return null;

  const show = (e: { currentTarget: HTMLElement }) => {
    returnFocus.current = e.currentTarget;
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    returnFocus.current?.focus();
  };

  const label =
    status.state === "downloading"
      ? `Downloading Workbench ${status.version}`
      : status.state === "ready"
        ? `Workbench ${status.version} is ready to install`
        : `Workbench ${status.version} is available`;

  return (
    <>
      <button
        type="button"
        onClick={show}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        className={`flex h-5 items-center gap-1.5 rounded px-1.5 hover:bg-hover ${status.state === "downloading" ? "tabular-nums hover:text-fg" : "font-medium text-brand-text"}`}
      >
        {status.state === "downloading" ? (
          <>
            <Download aria-hidden size={12} strokeWidth={2} />
            Downloading update{status.percent !== undefined && ` ${status.percent}%`}
          </>
        ) : (
          <>
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-brand" />
            {status.state === "ready" ? "Update ready" : "Update available"}
          </>
        )}
      </button>
      {open && <UpdateDialog offer={status} title={label} onClose={close} />}
    </>
  );
}

function UpdateDialog({ offer, title, onClose }: { offer: Offer; title: string; onClose: () => void }) {
  // Focus goes to the dialog itself (see Dialog), never to Restart: it can open
  // while you're typing, and an Enter meant for something else mustn't restart the app.
  const [installing, setInstalling] = useState(false);

  const { version, current, notes, releaseUrl } = offer;
  const percent = offer.state === "downloading" ? (offer.percent ?? 0) : 100;

  return (
    <Dialog labelledBy="update-title" describedBy="update-versions" onClose={onClose} className="max-w-xl">
      <header className="flex items-start justify-between gap-3 border-b border-line px-6 pt-5 pb-4">
        <div>
          <h2 id="update-title" className="text-[18px] font-normal text-fg">
            {title}
          </h2>
          <p id="update-versions" className="mt-0.5 text-[13px] text-fg-3">
            You have <span className="tabular-nums">{current}</span>
            {notes?.date && (
              <>
                {" · "}Released <time dateTime={notes.date}>{formatReleaseDate(notes.date)}</time>
              </>
            )}
          </p>
        </div>
        <Button variant="plain" size="sm" icon={X} onClick={onClose} aria-label="Close" className="-mr-2" />
      </header>

      <div tabIndex={0} aria-label={`What's new in ${version}`} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5 focus-visible:-outline-offset-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className="text-[15px] font-medium text-fg">What&apos;s new</h3>
          {releaseUrl && notes && (
            <a href={releaseUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12.5px] text-brand-text hover:underline">
              Release on GitHub
              <ExternalLink aria-hidden size={12} strokeWidth={2} />
            </a>
          )}
        </div>
        {notes ? (
          <ReleaseChanges summary={notes.summary} changes={notes.changes} />
        ) : (
          <p className="mt-1.5 text-[13.5px] text-fg-2">
            This release&apos;s notes are on GitHub.{" "}
            {releaseUrl && (
              <a href={releaseUrl} target="_blank" rel="noopener noreferrer" className="text-brand-text hover:underline">
                Read them there
              </a>
            )}
          </p>
        )}
      </div>

      <footer className="flex items-center gap-3 border-t border-line px-6 py-4">
        <div className="min-w-0 flex-1 text-[12.5px] text-fg-3">
          {offer.state === "downloading" ? (
            <div className="flex items-center gap-2.5">
              <div
                role="progressbar"
                aria-label={`Downloading ${version}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                className="h-1.5 w-36 overflow-hidden rounded-full bg-line"
              >
                <div className="h-full rounded-full bg-brand transition-[width] duration-200" style={{ width: `${percent}%` }} />
              </div>
              <span className="tabular-nums">Downloading… {percent}%</span>
            </div>
          ) : offer.state === "ready" ? (
            "Takes a few seconds. Dev servers keep running."
          ) : (
            "Install it in place of this one. Your settings stay."
          )}
        </div>
        <Button variant="secondary" onClick={onClose} className="shrink-0">
          Later
        </Button>
        {offer.state === "manual" ? (
          <LinkButton variant="primary" icon={Download} href={offer.url} className="shrink-0">
            Download
          </LinkButton>
        ) : (
          <Button
            variant="primary"
            icon={RotateCw}
            spin={installing}
            disabled={offer.state === "downloading" || installing}
            className="shrink-0"
            onClick={() => {
              setInstalling(true);
              (window.workbench ?? previewDesktop())?.installUpdate();
            }}
          >
            Restart to update
          </Button>
        )}
      </footer>
    </Dialog>
  );
}
