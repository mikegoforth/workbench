/**
 * What changed in each release. What's new (click the version in the bar at
 * the bottom of the window) and the update dialog show a release's
 * highlights, with a link to its GitHub release, whose description lists
 * every change (scripts/release-notes.mjs).
 * Written for the person using the app, the way most apps write release
 * notes: present tense, second person, plain words, no internal names.
 * A new feature leads with its name ("Checks page: see every failing
 * check…"); a fix reads "Fixed an issue where…". Fold small UI changes into
 * one line ("Refreshed design: …"). Leave out tests and refactors. Newest first.
 *
 * Add notes in the PR that makes the change, under the next version (no date
 * yet). The app only shows versions up to the one it's running, so upcoming
 * notes stay hidden until the release PR bumps the version and sets the date.
 * A test checks the current version has dated notes.
 */

export type ChangeKind = "new" | "changed" | "fixed" | "security";

export interface Release {
  version: string;
  /** Release day, YYYY-MM-DD. Unset until the version is released. */
  date?: string;
  summary?: string;
  /**
   * The few things worth knowing about, which is all What's new and the
   * update dialog show (with a link to the full notes on GitHub): a short
   * feature name ("Backup and restore") and one sentence on what you can do
   * with it. Up to five. A test asks for them on the current version.
   */
  highlights?: { title: string; text: string }[];
  /** Everything, for the GitHub release (scripts/release-notes.mjs). The app shows it only for a release without highlights. */
  changes: { kind: ChangeKind; text: string }[];
}

/** Where each version's full release notes are published (the GitHub release made from these notes). */
export const RELEASES_URL = "https://github.com/mikegoforth/workbench/releases";

export function releaseUrl(version: string): string {
  return `${RELEASES_URL}/tag/v${version}`;
}

export const RELEASES: Release[] = [
  {
    version: "1.1.0",
    date: "2026-12-02",
    highlights: [
      { title: "Cleanup and Archive", text: "Free up space after a quick review, and archive projects you're done with." },
      { title: "Status page", text: "See at a glance whether GitHub, Docker and Git are working for you." },
      { title: "A more native desktop app", text: "Right-click menus, keyboard shortcuts and the window's own title bar." },
      { title: "Update notifications", text: "See what's new in each update, and install it with one click." },
      { title: "Backup and restore", text: "Save your settings, notes and todos to a file, and restore them anytime." },
    ],
    changes: [
      {
        kind: "new",
        text: "Cleanup page: find what takes up space or clutters your projects, such as Docker build cache, images and volumes nothing uses, stopped containers, folders a project can rebuild (like node_modules), merged branches and stashes, and clear what you pick after reviewing exactly what will go. A Dashboard tile shows how much space you can reclaim.",
      },
      {
        kind: "new",
        text: "Archive projects: pack a project you're done with into a single file in your projects folder, with its history, uncommitted work and .env files, and restore it from the Archived page whenever you need it. Workbench checks the archive before it removes the folder. Archive a project from its ⋮ or right-click menu, or archive stale projects from Cleanup.",
      },
      {
        kind: "new",
        text: "Status page: a status light for everything Workbench depends on, including GitHub, your GitHub sign-in and rate limit, Docker, Git, your project folders and Workbench's data, with the fix beside anything that needs one.",
      },
      {
        kind: "new",
        text: "Update notifications: when a new version is available, Workbench shows what's new and lets you restart to install it.",
      },
      {
        kind: "new",
        text: "Backup and restore: save your settings, notes and todos to a file, and restore them at any time. Workbench keeps a copy of your current data before restoring.",
      },
      {
        kind: "new",
        text: "Menu bar icon: open Workbench, Preferences, backups and updates from the menu bar (the system tray on Windows and Linux). The icon changes when an update is ready.",
      },
      {
        kind: "new",
        text: "Alerts and running projects in the menu bar: the menu bar menu shows how many alerts you have and lists your running projects, each with Open and Stop. On macOS the Dock icon shows your alert count too.",
      },
      {
        kind: "new",
        text: "Open at Login: start Workbench when you log in, from the menu bar menu (macOS and Windows).",
      },
      {
        kind: "new",
        text: "Right-click menus: right-click a project, port or container for its actions, such as Open in Finder (File Explorer on Windows) or Copy Path, in the desktop app and in a browser.",
      },
      {
        kind: "new",
        text: "Keyboard shortcuts: in the desktop app, Cmd+1 to Cmd+9 open pages, Cmd+K opens search, Cmd+[ and Cmd+] go back and forward, and Cmd+R refreshes every project. On Windows and Linux, use Ctrl, with Alt+Left and Alt+Right to go back and forward.",
      },
      {
        kind: "new",
        text: "Drop a folder onto the desktop app's window to add it to your project folders.",
      },
      {
        kind: "changed",
        text: "Desktop window: on macOS and Windows the top bar is now the window's title bar, with back and forward buttons beside search (your mouse's back and forward buttons work too), and the window reopens where you left it, at the same size.",
      },
      {
        kind: "changed",
        text: "Pull requests is now an inbox sorted by what to do next: pull requests to review, yours to fix, and yours ready to merge, with those waiting on others and drafts folded away.",
      },
      {
        kind: "changed",
        text: "Alerts groups problems by kind, failing ones first, with one fix for all of them where there is one, such as Pull all. Alerts has moved from the sidebar to a bell in the top bar.",
      },
      {
        kind: "changed",
        text: "The Commits page is now Activity: a day-by-day feed of every commit in your projects, by anyone, with filters for your own commits or one person's.",
      },
      {
        kind: "changed",
        text: "Todos is one list grouped by project: add a todo for any project from the top, tick it off, edit it in place, or delete it and undo.",
      },
      {
        kind: "changed",
        text: "The Dashboard is a grid of tiles for Alerts, Pull requests, Cleanup and running projects, beside the work calendar and recently opened projects.",
      },
      {
        kind: "changed",
        text: "Projects is a compact table, one line per project unless something needs you, and you can show only your projects or filter by author. Open in your editor is now in each project's ⋮ menu.",
      },
      {
        kind: "changed",
        text: "Containers shows each running stack as a card with its containers' health, uptime, ports, CPU, memory and logs, and folds stopped stacks into one list.",
      },
      {
        kind: "changed",
        text: "One refresh button: the top bar's refresh (Cmd+R in the desktop app) rescans every project and reloads the page you're on, in place of each page's own refresh button.",
      },
      {
        kind: "changed",
        text: "Node.js is now optional on macOS and Linux: Workbench opens without it, and only JavaScript projects need it. A project's page tells you when Node.js is missing or doesn't match the version the project requires.",
      },
      {
        kind: "changed",
        text: "What's new now shows the highlights of each release, with a link to its full release notes on GitHub. Earlier releases are one click away.",
      },
      {
        kind: "changed",
        text: "Refreshed design: the main pages no longer have title bars, every page sits on a dotted background, and everything you can click shows a pointing hand.",
      },
      {
        kind: "fixed",
        text: "Fixed an issue where the desktop app didn't remember your color theme between launches.",
      },
      {
        kind: "fixed",
        text: "Fixed an issue where What's new didn't mark a new version's notes as unread after an update.",
      },
      {
        kind: "fixed",
        text: "Fixed an issue where Copy buttons didn't copy anything in the desktop app.",
      },
      {
        kind: "fixed",
        text: "Fixed an issue where the collapsed sidebar showed the failing Checks count in the accent color instead of red.",
      },
    ],
  },
  {
    version: "1.0.0",
    date: "2026-11-28",
    highlights: [
      { title: "Branch sync", text: "Rebase a branch that's ahead and behind in one click, and undo it if you need to." },
      { title: "Checks", text: "See every failing check across your projects, and re-run failed jobs." },
      { title: "Clearer alerts", text: "Find out why a container failed, with its logs one click away." },
      { title: "Multiple project folders", text: "Keep your projects in more than one folder." },
      { title: "A simpler Workbench", text: "A focused Dashboard, fewer pages, and project pages that fit on one screen." },
    ],
    summary:
      "Workbench 1.0: calmer and simpler. Fewer pages and buttons, a Dashboard that says what needs you in plain words, project pages that fit on one screen, Ports as a tree, more than one projects folder, and running from source is local-only.",
    changes: [
      {
        kind: "new",
        text: "Branch sync: rebase a branch that's both ahead and behind in one click. Workbench cancels the rebase if anything conflicts, and you can undo it for 15 minutes. Pull all updates every project that's only behind.",
      },
      {
        kind: "new",
        text: "Checks page: see every failing check across your projects and pull requests, view logs from failed GitHub Actions runs, and re-run failed jobs. Requires the GitHub CLI.",
      },
      {
        kind: "new",
        text: "Container alerts: when a container fails, Alerts explains why in a few words, such as \"db out of memory\", with its logs one click away.",
      },
      {
        kind: "new",
        text: "Work calendar: the Dashboard shows the days you committed and what you worked on. You can turn it off in Preferences.",
      },
      {
        kind: "new",
        text: "Recently opened: return to your last five projects from the Dashboard.",
      },
      {
        kind: "new",
        text: "Multiple project folders: add folders in Preferences, and every folder inside them becomes a project.",
      },
      {
        kind: "new",
        text: "Ports overview: see every listening port grouped by what's using it, with ports reachable from your network highlighted.",
      },
      {
        kind: "new",
        text: "Container logs: a project's logs now open in a drawer at the bottom of its page.",
      },
      {
        kind: "changed",
        text: "The Dashboard now leads with what needs your attention: one line per issue, with the action that resolves it.",
      },
      {
        kind: "changed",
        text: "Simplified pages: project pages have three tabs instead of seven, and stopped stacks on Containers collapse to a single line. The Running page has been retired in favor of the Dashboard, project pages and Ports.",
      },
      {
        kind: "changed",
        text: "Clearer navigation: Needs attention is now Alerts, CI is now Checks, and Activity is now Commits. The sidebar lists only pages, and settings have moved to the account menu in the top right. Search still recognizes the old names.",
      },
      {
        kind: "changed",
        text: "Refreshed design: a new app icon, and updated buttons, tabs, menus and badges across all themes.",
      },
      {
        kind: "changed",
        text: "The Matrix, Cyberpunk and Crypto themes have been removed for now. If you were using one, Workbench switches to Light.",
      },
      {
        kind: "changed",
        text: "Project pages have a single address (?p=<name>), whichever page you open them from; Back still returns you there.",
      },
      {
        kind: "changed",
        text: "The app name is now capitalized as Workbench in the window title, setup, dialogs and messages.",
      },
      {
        kind: "fixed",
        text: "Fixed an issue where parked projects stayed hidden after their issues changed.",
      },
      {
        kind: "fixed",
        text: "Fixed an issue where a background service started in a project's folder appeared as part of that project on Ports.",
      },
      {
        kind: "fixed",
        text: "Fixed an issue in 0.1.4 where the Ports page showed the Containers page.",
      },
      {
        kind: "security",
        text: "Hardened Workbench's local server against requests from other computers and from websites.",
      },
      {
        kind: "security",
        text: "When run from source (npm run dev or npm start), Workbench now listens on 127.0.0.1:3210 only. Previously it listened on all network interfaces on port 3000, where other machines on your network could reach its API. The desktop app was already local-only.",
      },
      {
        kind: "security",
        text: "The local API now rejects any write request that isn't JSON before it reaches a feature, so websites can't send it commands, including when Workbench runs from source.",
      },
    ],
  },
  {
    version: "0.1.4",
    date: "2026-11-10",
    highlights: [
      { title: "Pull requests", text: "See every pull request waiting on your review, or opened by you, in one place." },
      { title: "Color themes", text: "Choose from six color themes, including two high-contrast ones." },
      { title: "Containers", text: "See every Docker container on your computer, grouped by project." },
      { title: "Ports", text: "See what's listening on each port, and which ports other computers can reach." },
      { title: "Your editor and terminal", text: "Open projects in the editor and terminal you prefer." },
    ],
    changes: [
      {
        kind: "new",
        text: "Pull requests: every open pull request across GitHub that's waiting on your review or is yours, with its checks and review state, in one place. The sidebar counts the ones waiting on you, and a PR in a repo you have locally links to its project.",
      },
      {
        kind: "new",
        text: "Color themes: Light, Paper, Dark, Dimmed and two high-contrast themes, or follow your system. Pick one from the palette button in the top bar; use the arrow keys to preview each before you choose.",
      },
      {
        kind: "new",
        text: "Three special themes with character: Matrix (phosphor green in terminal type, with digital rain behind the page), Cyberpunk (a neon city backdrop, glitching titles and cut-corner controls) and Crypto (gold on midnight, with ticker green and red).",
      },
      {
        kind: "new",
        text: "Containers page: every Docker container on this computer, by project and compose stack, with health, ports, uptime, CPU and memory. Problems come first; Start, Stop or Restart a project's stacks, and find leftover containers that belong to no project (Stop or Remove them, after you confirm).",
      },
      {
        kind: "new",
        text: "Ports: every TCP port listening on your computer and what's using it (a project's dev server or script, a Docker container, or another app), flagging any open beyond localhost. Open web ports in the browser, and stop what Workbench runs right from the list.",
      },
      {
        kind: "new",
        text: "Preferences, under Settings: open projects in Cursor, Zed, Windsurf, Sublime Text, IntelliJ IDEA or WebStorm instead of VS Code, and in iTerm2, Warp, Ghostty or another terminal you have, choose your color theme, and have projects rescanned every 30 seconds, minute or 5 minutes.",
      },
      {
        kind: "changed",
        text: "A roomier, calmer layout: more space around cards and rows, softer corners, and a lighter top bar and sidebar.",
      },
      {
        kind: "changed",
        text: "A project's page now opens with where you left off (branch, uncommitted work, last commit, stashes), then what needs attention and how to run it. Start and Stop live in one place, at the top, and Start warns you when a setup issue may stop it.",
      },
      {
        kind: "new",
        text: "Changed files are grouped (conflicts first) with a filter, common scripts come first with a search box, and [ and ] switch between a project's tabs.",
      },
      {
        kind: "changed",
        text: "Setup leaves the sidebar once everything is installed, and comes back with a count when a tool needs attention. It's always a search away.",
      },
      {
        kind: "changed",
        text: "Dev servers is now called Running: it lists everything running for your projects (dev servers, scripts and containers).",
      },
      {
        kind: "fixed",
        text: "A project page no longer says \"In sync\" before it has fetched, shows a Checks link without checks, or calls a project with uncommitted work \"All clear\". Counts show a dash, not 0, while the first scan runs.",
      },
    ],
  },
  {
    version: "0.1.3",
    date: "2026-11-09",
    highlights: [
      { title: "Security update", text: "Improves how Workbench keeps track of running dev servers and scripts." },
    ],
    changes: [
      {
        kind: "security",
        text: "Hardened how Workbench names the files that track your running dev servers and scripts, so they always stay inside its own data folder.",
      },
    ],
  },
  {
    version: "0.1.2",
    date: "2026-11-09",
    highlights: [
      { title: "Windows and Linux", text: "Workbench now runs on Windows and Linux, and installs its own updates." },
      { title: "What's new", text: "See what changed in each release from inside Workbench." },
      { title: "Security update", text: "Projects opened in VS Code no longer inherit Workbench's private settings." },
    ],
    changes: [
      {
        kind: "new",
        text: "Workbench runs on Windows and Linux. On Windows, run the installer; on Linux, make the AppImage executable and open it. Both install their own updates.",
      },
      {
        kind: "new",
        text: "See which version you're running, and what changed in each release, from What's new at the bottom of the sidebar.",
      },
      {
        kind: "security",
        text: "Projects opened in VS Code no longer inherit Workbench's private settings, including the key that protects its connection to its own window.",
      },
    ],
  },
  {
    version: "0.1.1",
    date: "2026-11-09",
    highlights: [
      { title: "Security update", text: "The README tab no longer opens files outside the project." },
      { title: "Complete container logs", text: "Container logs show every line again, including progress bars." },
      { title: "Node.js 22.12", text: "Setup now asks for Node.js 22.12 or later, which still gets security fixes." },
    ],
    changes: [
      {
        kind: "security",
        text: "The README tab won't open a file outside the project. A cloned repo could make its README a link to a private file on your computer, such as an SSH key.",
      },
      {
        kind: "fixed",
        text: "Container logs show every line again, including output from containers that run with a terminal and progress bars that redraw in place.",
      },
      {
        kind: "changed",
        text: "Setup now asks for Node.js 22.12 or later, because Node 20 no longer receives security fixes.",
      },
    ],
  },
  {
    version: "0.1.0",
    date: "2026-11-09",
    highlights: [
      { title: "Dashboard", text: "See what needs attention across all your projects in one place." },
      { title: "One-click start", text: "Start and stop a project's containers and dev server in one click." },
      { title: "Notes and todos", text: "Keep notes and todos next to each project's changes." },
    ],
    summary: "The first release.",
    changes: [
      {
        kind: "new",
        text: "A dashboard of what needs attention across every project: failing CI, pull requests waiting on you, uncommitted or unpushed work, branches behind, and crashed containers.",
      },
      { kind: "new", text: "Start and stop a project's containers and dev server in one click, run its scripts, and read the output." },
      { kind: "new", text: "Notes and todos for each project, next to its changed files and branch state, so you can pick up where you left off." },
      { kind: "new", text: "Open any project in VS Code, Terminal or GitHub." },
      { kind: "new", text: "Setup checks for Node.js, Docker, Git, the GitHub CLI and VS Code, and links to anything missing." },
      { kind: "new", text: "A banner tells you when a new version is out." },
    ],
  },
];

/** The running version, from package.json at build time (see next.config.ts). */
export const APP_VERSION: string = process.env.WORKBENCH_VERSION ?? "0.0.0";

/** Negative, zero or positive as a is older than, the same as, or newer than b ("0.1.10" > "0.1.9"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

/** The releases up to `version` (upcoming notes stay hidden), newest first. */
export function releasesUpTo(version: string): Release[] {
  return RELEASES.filter((r) => compareVersions(r.version, version) <= 0);
}

/** "Nov 9, 2026". Dates are calendar days, so they're read as UTC to avoid shifting a day. */
export function formatReleaseDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
