"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { ArrowLeft, ArrowRight, Ellipsis, Menu as MenuIcon, RefreshCw, Search } from "lucide-react";
import { timeAgo } from "@/lib/format";
import AccountMenu from "./AccountMenu";
import type { View } from "./model";
import { Button, Kbd, Logo } from "./ui";
import { useDesktop, useIsMac } from "./usePlatform";

// Whether history has somewhere to go back or forward to (Chromium's Navigation API; the
// desktop app is Chromium). A browser without it gets both buttons enabled.
function subscribeHistory(onChange: () => void) {
  if (typeof navigation === "undefined") return () => {};
  navigation.addEventListener("currententrychange", onChange);
  return () => navigation.removeEventListener("currententrychange", onChange);
}
const historySnapshot = () =>
  typeof navigation === "undefined" ? "back forward" : `${navigation.canGoBack ? "back" : ""} ${navigation.canGoForward ? "forward" : ""}`;

/**
 * In the desktop app, back and forward (there are no browser buttons there), from
 * the buttons, the mouse's back and forward buttons, or the Go menu (main.ts).
 */
function useHistoryButtons(desktop: boolean) {
  const state = useSyncExternalStore(subscribeHistory, historySnapshot, () => "");
  useEffect(() => {
    if (!desktop) return;
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) history.back();
      else if (e.button === 4) history.forward();
    };
    window.addEventListener("mouseup", onMouseUp);
    return () => window.removeEventListener("mouseup", onMouseUp);
  }, [desktop]);
  return { canGoBack: state.includes("back"), canGoForward: state.includes("forward") };
}

/** Windows draws its window buttons over the top bar: keep them in the bar's colors, whatever the theme. */
function useTitleBarColors(header: RefObject<HTMLElement | null>, windows: boolean) {
  useEffect(() => {
    const el = header.current;
    if (!windows || !el) return;
    const send = () => {
      const style = getComputedStyle(el);
      window.workbench?.setTitleBarColors?.({ background: style.backgroundColor, foreground: style.color });
    };
    send();
    const observer = new MutationObserver(send);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, [header, windows]);
}

/**
 * The console's top bar: nav toggle, product name, project picker, the big
 * search box, the Alerts bell, rescan, and the account menu (which holds the settings).
 */
export default function AppBar({
  onToggleNav,
  onHome,
  currentProject,
  onSearch,
  scannedAt,
  scanning,
  onRescan,
  view,
  hiddenCount,
  setupIssues,
  onGo,
  alerts,
}: {
  onToggleNav: () => void;
  onHome: () => void;
  currentProject: string | null;
  onSearch: () => void;
  scannedAt: string | null;
  scanning: boolean;
  onRescan: () => void;
  view: View;
  /** Undefined while the first scan is still counting. */
  hiddenCount: number | undefined;
  setupIssues: number;
  onGo: (view: View) => void;
  /** The Alerts bell (AlertsBell), beside Refresh. */
  alerts?: ReactNode;
}) {
  const isMac = useIsMac();
  const desktop = useDesktop();
  const header = useRef<HTMLElement>(null);
  const { canGoBack, canGoForward } = useHistoryButtons(!!desktop);
  useTitleBarColors(header, desktop === "win32");
  return (
    // Phones: one row (menu, logo, search, controls). From tablets up, three columns, so search sits in the
    // middle of the window whatever the widths either side of it.
    // In the desktop app it's also the window's title bar (app-titlebar in globals.css).
    <header
      ref={header}
      className="app-titlebar relative z-30 flex h-(--appbar-h) shrink-0 items-center gap-1.5 border-b border-line bg-sidebar px-2 text-fg sm:gap-3 sm:px-4 md:grid md:grid-cols-[1fr_minmax(0,42rem)_1fr]"
    >
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
      {/* Small screens only: it opens the navigation drawer. On desktop the sidebar has its own collapse button. */}
      <span className="lg:hidden">
        <Button variant="plain" size="md" icon={MenuIcon} onClick={onToggleNav} aria-label="Navigation menu" title="Navigation menu" />
      </span>

      {/* Windows: the app's menus (File, Edit, View, Go), since there's no menu bar under a custom title bar. */}
      {desktop === "win32" && (
        <Button variant="plain" size="md" icon={Ellipsis} onClick={() => window.workbench?.showAppMenu?.()} aria-label="Menu" title="Menu" />
      )}

      {/* The way to the Dashboard (the sidebar has no item for it). */}
      <button
        type="button"
        onClick={onHome}
        aria-label="Dashboard"
        aria-current={view === "dashboard" && !currentProject ? "page" : undefined}
        className="flex shrink-0 items-center gap-2 rounded px-1.5 py-1 hover:bg-hover"
        title="Dashboard"
      >
        <Logo />
        <span className="hidden text-[19px] tracking-[-0.01em] text-fg-2 sm:inline">
          <span className="font-medium text-fg">work</span>bench
        </span>
      </button>
      </div>

      {/* Back and forward (desktop app only, beside search, as in VS Code's command center), then search. */}
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <div className="desktop-only shrink-0 items-center">
          <Button variant="plain" size="sm" icon={ArrowLeft} onClick={() => history.back()} disabled={!canGoBack} aria-label="Back" title={isMac ? "Back (⌘[)" : "Back (Alt+←)"} />
          <Button variant="plain" size="sm" icon={ArrowRight} onClick={() => history.forward()} disabled={!canGoForward} aria-label="Forward" title={isMac ? "Forward (⌘])" : "Forward (Alt+→)"} />
        </div>
        <button
          type="button"
          onClick={onSearch}
          className="app-search flex h-10 min-w-0 flex-1 items-center gap-3 rounded-xl border border-line bg-surface px-4 text-[14px] text-fg-3 transition-colors hover:border-line-strong"
        >
          <Search aria-hidden size={18} strokeWidth={2} className="shrink-0 text-fg-2" />
          {/* The one way to a project (or a page), from anywhere: also ⌘K or /. */}
          <span className="truncate">
            <span className="sm:hidden">Search</span>
            <span className="hidden sm:inline">Go to a project, branch or page (/)</span>
          </span>
          <span className="ml-auto hidden sm:inline-flex">
            <Kbd>{isMac ? "⌘K" : "Ctrl K"}</Kbd>
          </span>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-0.5 md:justify-self-end">
        <span className="mr-1 hidden text-[12.5px] text-fg-3 xl:inline" aria-live="polite">
          {scanning ? "Scanning your project folders…" : scannedAt ? `Scanned ${timeAgo(scannedAt)}` : ""}
        </span>
        {alerts}
        <Button
          variant="plain"
          size="md"
          icon={RefreshCw}
          spin={scanning}
          onClick={onRescan}
          disabled={scanning}
          aria-label="Refresh"
          title="Refresh every project and this page"
        />
        <AccountMenu view={view} hiddenCount={hiddenCount} setupIssues={setupIssues} onGo={onGo} />
      </div>
    </header>
  );
}
