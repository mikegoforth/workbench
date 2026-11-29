/**
 * Update state the main process sends to the page. Shared by the Electron
 * main process, the preload script and the Next.js app.
 *
 * - "idle": nothing to report (up to date, or not checked yet)
 * - "downloading": a newer version is downloading in the background
 * - "ready": downloaded; restarting installs it
 * - "manual": a newer version exists but can't install itself (an unsigned
 *   build, or the install failed), so the page links to its download
 */
export type UpdateStatus =
  | { state: "idle"; current: string }
  | ({ state: "downloading"; percent?: number } & Offered)
  | ({ state: "ready" } & Offered)
  | ({ state: "manual"; url: string } & Offered);

/** The newer version on offer, and what the page shows about it. */
interface Offered {
  current: string;
  version: string;
  /** Its release notes, when the release has them. */
  notes?: UpdateNotes;
  /** Its release page on GitHub. */
  releaseUrl?: string;
  /** Pretend (a development build run with WORKBENCH_UPDATE_PREVIEW): the page asks every time, not once per version. */
  preview?: boolean;
}

/** A release's notes, in the shape of src/lib/releaseNotes.ts (which only holds versions up to the running one). */
export interface UpdateNotes {
  /** Release day, YYYY-MM-DD. */
  date?: string;
  summary?: string;
  highlights?: { title: string; text: string }[];
  changes: { kind: "new" | "changed" | "fixed" | "security"; text: string }[];
}

/** Pages the desktop app's menus can open in the window. */
export type DesktopPage = "preferences";

/** What the preload script exposes on `window.workbench` in the desktop app. */
export interface WorkbenchDesktop {
  version: string;
  /**
   * The computer's OS. The page's head script copies it to <html data-desktop>
   * before the first paint, which is how the top bar becomes the window's
   * title bar (globals.css). Absent in the browser preview of updates.
   */
  platform?: "darwin" | "win32" | "linux";
  getUpdate(): Promise<UpdateStatus>;
  onUpdate(listener: (status: UpdateStatus) => void): () => void;
  installUpdate(): Promise<void>;
  checkForUpdates(): Promise<void>;
  /** The app's menus (and the menu-bar icon) asking the page to show one of its pages. */
  onOpenPage(listener: (page: DesktopPage) => void): () => void;
  /** The top bar's colors, for the window buttons drawn over it on Windows (ignored elsewhere). */
  setTitleBarColors?(colors: { background: string; foreground: string }): void;
  /** Windows: opens the app's menus (File, Edit, View, Go) under the top bar's menu button. */
  showAppMenu?(): void;
}
