"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, ExternalLink, X } from "lucide-react";
import { APP_VERSION, formatReleaseDate, releaseUrl, releasesUpTo, type ChangeKind, type Release } from "@/lib/releaseNotes";
import type { Tone } from "@/lib/status";
import { Badge, Button, Dialog, TextButton } from "./ui";

// Which version's notes were last opened. Unset on a first install, so a new
// user isn't nudged; after an update it no longer matches, which shows the dot.
const SEEN_KEY = "workbench-notes-seen";
const SEEN_EVENT = "workbench-notes-seen";

const RELEASES = releasesUpTo(APP_VERSION);
const hasNotes = RELEASES.some((r) => r.version === APP_VERSION);

function readSeen(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return APP_VERSION; // Storage blocked: never show the dot.
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, APP_VERSION);
  } catch {
    // Storage blocked: nothing to remember.
  }
  window.dispatchEvent(new Event(SEEN_EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(SEEN_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(SEEN_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

const KIND: Record<ChangeKind, { label: string; tone: Tone }> = {
  new: { label: "New", tone: "info" },
  changed: { label: "Changed", tone: "neutral" },
  fixed: { label: "Fixed", tone: "ok" },
  security: { label: "Security", tone: "warn" },
};

/**
 * The version, in the status bar at the bottom of the window; clicking it opens
 * the release notes. A dot marks notes for a version you haven't opened yet
 * (after an update).
 */
export default function WhatsNew() {
  const [open, setOpen] = useState(false);
  // The server renders no dot; the stored value takes over after hydration.
  const seen = useSyncExternalStore(subscribe, readSeen, () => APP_VERSION);
  const unseen = hasNotes && seen !== null && seen !== APP_VERSION;
  const trigger = useRef<HTMLButtonElement>(null);

  // First run: remember this version silently, so only later updates show the dot.
  useEffect(() => {
    if (readSeen() === null) markSeen();
  }, []);

  const show = () => {
    setOpen(true);
    if (unseen) markSeen();
  };
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const label = `What's new in Workbench ${APP_VERSION}${unseen ? " (unread)" : ""}`;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={show}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        className={`flex h-5 items-center gap-1.5 rounded px-1.5 tabular-nums hover:bg-hover hover:text-fg ${unseen ? "font-medium text-fg" : ""}`}
      >
        {unseen && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-brand" />}
        Workbench v{APP_VERSION}
      </button>
      {open && <ReleaseNotesDialog onClose={close} />}
    </>
  );
}

/** Notes for the version you're on, with earlier releases a click away. */
function ReleaseNotesDialog({ onClose }: { onClose: () => void }) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const [showEarlier, setShowEarlier] = useState(false);
  const [latest, ...earlier] = RELEASES;

  useEffect(() => {
    closeButton.current?.focus();
  }, []);

  return (
    <Dialog labelledBy="whats-new-title" describedBy="whats-new-version" onClose={onClose}>
      <header className="flex items-start justify-between gap-3 border-b border-line px-6 pt-5 pb-4">
        <div>
          <h2 id="whats-new-title" className="text-[18px] font-normal text-fg">
            What&apos;s new
          </h2>
          <p id="whats-new-version" className="mt-0.5 text-[13px] text-fg-3">
            You&apos;re on Workbench <span className="tabular-nums">{APP_VERSION}</span>
          </p>
        </div>
        <Button ref={closeButton} variant="plain" size="sm" icon={X} onClick={onClose} aria-label="Close" className="-mr-2" />
      </header>

      <div tabIndex={0} aria-label="Release notes" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 focus-visible:-outline-offset-2">
        {latest && <ReleaseSection release={latest} />}
        {earlier.length > 0 && (
          <>
            <div className="border-t border-line py-4">
              <TextButton onClick={() => setShowEarlier((s) => !s)} aria-expanded={showEarlier} aria-controls="earlier-releases" className="inline-flex items-center gap-1">
                {showEarlier ? "Hide earlier releases" : `Show ${earlier.length} earlier ${earlier.length === 1 ? "release" : "releases"}`}
                <ChevronDown aria-hidden size={14} strokeWidth={2} className={`transition-transform ${showEarlier ? "rotate-180" : ""}`} />
              </TextButton>
            </div>
            <div id="earlier-releases" hidden={!showEarlier}>
              {earlier.map((release) => (
                <ReleaseSection key={release.version} release={release} className="border-t border-line" />
              ))}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

function ReleaseSection({ release, className = "" }: { release: Release; className?: string }) {
  return (
    <section aria-labelledby={`release-${release.version}`} className={`py-5 ${className}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 id={`release-${release.version}`} className="text-[15px] font-medium text-fg tabular-nums">
          Version {release.version}
        </h3>
        {release.date && (
          <time dateTime={release.date} className="text-[12.5px] text-fg-3">
            {formatReleaseDate(release.date)}
          </time>
        )}
        {release.version === APP_VERSION && (
          <Badge tone="info" className="self-center">
            Installed
          </Badge>
        )}
      </div>
      <ReleaseNotes highlights={release.highlights} summary={release.summary} changes={release.changes} url={releaseUrl(release.version)} />
    </section>
  );
}

/**
 * What a release brings: its highlights (or, for an older release without
 * any, its list of changes), then a link to the full release notes on GitHub.
 * Also shown for an update on offer.
 */
export function ReleaseNotes({ highlights, summary, changes, url }: Pick<Release, "highlights" | "summary" | "changes"> & { url?: string }) {
  return (
    <>
      {highlights?.length ? (
        <ul className="mt-3.5 space-y-3.5">
          {highlights.map((h) => (
            <li key={h.title} className="flex gap-3">
              <span aria-hidden className="mt-[7px] size-1.5 shrink-0 rounded-full bg-brand" />
              <div className="max-w-[62ch]">
                <p className="text-[14px] font-medium text-fg">{h.title}</p>
                <p className="mt-0.5 text-[13.5px] leading-relaxed text-fg-2">{h.text}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ReleaseChanges summary={summary} changes={changes} />
      )}
      {url && (
        <a href={url} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-1 text-[13px] text-brand-text hover:underline">
          Full release notes on GitHub
          <ExternalLink aria-hidden size={12} strokeWidth={2} />
        </a>
      )}
    </>
  );
}

/** A release's summary and its changes, each marked New, Changed, Fixed or Security. */
function ReleaseChanges({ summary, changes }: Pick<Release, "summary" | "changes">) {
  return (
    <>
      {summary && <p className="mt-1.5 text-[13.5px] text-fg-2">{summary}</p>}
      <ul className="mt-3.5 space-y-3">
        {changes.map((change, i) => (
          <li key={i} className="grid grid-cols-[4.75rem_minmax(0,1fr)] items-baseline gap-3">
            <span>
              <Badge tone={KIND[change.kind].tone}>{KIND[change.kind].label}</Badge>
            </span>
            <p className="max-w-[62ch] text-[13.5px] leading-relaxed text-fg-2">{change.text}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
