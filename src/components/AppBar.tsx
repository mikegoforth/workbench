"use client";

import { Menu as MenuIcon, RefreshCw, Search } from "lucide-react";
import { timeAgo } from "@/lib/format";
import AccountMenu from "./AccountMenu";
import type { View } from "./model";
import { Button, Kbd, Logo } from "./ui";
import { useIsMac } from "./usePlatform";

/**
 * The console's top bar: nav toggle, product name, project picker, the big
 * search box, rescan, and the account menu (which holds the settings).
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
}) {
  const isMac = useIsMac();
  return (
    // Phones: one row (menu, logo, search, controls). From tablets up, three columns, so search sits in the
    // middle of the window whatever the widths either side of it.
    <header className="relative z-30 flex h-14 shrink-0 items-center gap-1.5 border-b border-line bg-sidebar px-2 sm:gap-3 sm:px-4 md:grid md:grid-cols-[1fr_minmax(0,42rem)_1fr]">
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
      {/* Small screens only: it opens the navigation drawer. On desktop the sidebar has its own collapse button. */}
      <span className="lg:hidden">
        <Button variant="plain" size="md" icon={MenuIcon} onClick={onToggleNav} aria-label="Navigation menu" title="Navigation menu" />
      </span>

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

      <button
        type="button"
        onClick={onSearch}
        className="flex h-10 min-w-0 flex-1 items-center gap-3 rounded-xl border border-line bg-surface px-4 text-[14px] text-fg-3 transition-colors hover:border-line-strong md:w-full"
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

      <div className="flex shrink-0 items-center gap-0.5 md:justify-self-end">
        <span className="mr-1 hidden text-[12.5px] text-fg-3 xl:inline" aria-live="polite">
          {scanning ? "Scanning your project folders…" : scannedAt ? `Scanned ${timeAgo(scannedAt)}` : ""}
        </span>
        <Button
          variant="plain"
          size="md"
          icon={RefreshCw}
          spin={scanning}
          onClick={onRescan}
          disabled={scanning}
          aria-label="Refresh every project"
          title="Refresh every project"
        />
        <AccountMenu view={view} hiddenCount={hiddenCount} setupIssues={setupIssues} onGo={onGo} />
      </div>
    </header>
  );
}
