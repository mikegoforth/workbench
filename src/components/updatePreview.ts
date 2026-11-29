import { RELEASES } from "@/lib/releaseNotes";
import type { UpdateStatus, WorkbenchDesktop } from "../../electron/updateTypes";

// Development only: open the app in a browser with ?update-preview=ready (or
// downloading, manual, no-notes) to see the update prompt without a release. A
// fake updater stands in for the desktop app's, offering 1.0.0 to someone on
// 0.1.4 with 1.0.0's real notes. "downloading" counts up to 100%, then turns
// ready; Restart to update reloads the page as if the app restarted.

const STATES = ["ready", "downloading", "manual", "no-notes"] as const;
type PreviewState = (typeof STATES)[number];

// Read as the module loads: the Dashboard rewrites the address on mount.
const requested: PreviewState | null = (() => {
  if (process.env.NODE_ENV !== "development" || typeof window === "undefined") return null;
  const value = new URLSearchParams(location.search).get("update-preview");
  return STATES.find((s) => s === value) ?? null;
})();

let fake: WorkbenchDesktop | undefined;

/** The fake updater, when the address asked for one (once, so React's double mount in development doesn't start two). */
export function previewDesktop(): WorkbenchDesktop | undefined {
  if (!requested) return undefined;
  fake ??= createFake(requested);
  return fake;
}

function createFake(state: PreviewState): WorkbenchDesktop {
  const release = RELEASES.find((r) => r.version === "1.0.0");
  const releaseUrl = "https://github.com/mikegoforth/workbench/releases/tag/v1.0.0";
  const offered = {
    current: "0.1.4",
    version: "1.0.0",
    releaseUrl,
    notes: state === "no-notes" || !release ? undefined : { date: release.date, summary: release.summary, highlights: release.highlights, changes: release.changes },
  };
  let status: UpdateStatus =
    state === "manual"
      ? { state: "manual", ...offered, url: releaseUrl }
      : state === "downloading"
        ? { state: "downloading", ...offered, percent: 0 }
        : { state: "ready", ...offered };

  const listeners = new Set<(s: UpdateStatus) => void>();
  const emit = (next: UpdateStatus) => {
    status = next;
    listeners.forEach((listener) => listener(next));
  };

  if (status.state === "downloading") {
    let percent = 0;
    const timer = setInterval(() => {
      percent += 2;
      if (percent < 100) emit({ state: "downloading", ...offered, percent });
      else {
        clearInterval(timer);
        emit({ state: "ready", ...offered });
      }
    }, 160);
  }

  return {
    version: "0.1.4",
    getUpdate: async () => status,
    onUpdate: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    installUpdate: async () => {
      setTimeout(() => location.replace(location.pathname), 1500);
    },
    checkForUpdates: async () => {},
    onOpenPage: () => () => {},
  };
}
