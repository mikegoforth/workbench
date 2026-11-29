/**
 * What changed in each release, as shown in What's new (click the version in
 * the bar at the bottom of the window).
 * Written for the person using the app: features and fixes they'll notice,
 * not internal work like tests or refactors. Newest first.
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
  changes: { kind: ChangeKind; text: string }[];
}

export const RELEASES: Release[] = [
  {
    version: "1.1.0",
    changes: [
      {
        kind: "new",
        text: "When a new version is out, Workbench shows what's new in it, with Restart to update (or Download, for a Mac build that can't install updates itself). It asks once per version. Later puts it away, and Update ready in the bar at the bottom of the window brings it back and shows the download's progress.",
      },
      {
        kind: "new",
        text: "Workbench has an icon in the menu bar (the notification area on Windows and Linux) with Open Workbench, Preferences, backups and updates. It turns into an up arrow when an update is waiting.",
      },
      {
        kind: "new",
        text: "Back up your settings, notes and todos to a file, and restore them, from the menu-bar icon or the Workbench menu. Restoring saves what you had first, so you can go back.",
      },
      {
        kind: "fixed",
        text: "The desktop app remembers your color theme between launches, and What's new marks the notes of a version you've just updated to.",
      },
    ],
  },
  {
    version: "1.0.0",
    date: "2026-11-28",
    summary:
      "Workbench 1.0: calmer and simpler. Fewer pages and buttons, a Dashboard that says what needs you in plain words, project pages that fit on one screen, Ports as a tree, more than one projects folder, and running from source is local-only.",
    changes: [
      {
        kind: "new",
        text: "Branches that are both ahead and behind get one fix: Rebase shows what's coming in and which of your commits it will replay, then puts yours on top. If anything conflicts it backs out, so nothing changes. Push shows what it will send and is never forced. You can undo a rebase for 15 minutes, and Pull all updates every project that's only behind.",
      },
      {
        kind: "new",
        text: "When a container fails, Alerts says what happened in a few words, for example \"db out of memory\", with Logs one click away.",
      },
      {
        kind: "new",
        text: "A Checks page lists every check that isn't passing: on each project's checked-out branch, on each repo's default branch, and on your open pull requests. A failed GitHub Actions run shows its log right there, and Re-run failed starts just the failed jobs again. The Dashboard's Checks button takes you to it. Needs `gh auth login`.",
      },
      {
        kind: "new",
        text: "Your GitHub picture and username sit at the top right. Their menu holds the settings that were at the bottom of the sidebar: Preferences, Color theme, Projects folder, Hidden projects, and Setup when a tool needs fixing.",
      },
      {
        kind: "new",
        text: "A calendar on the right of the Dashboard marks the days you committed, across every project, and lists the chosen day's commits in order. Today brings it back to today and Last work jumps to the most recent day you worked. Turn it off in Preferences.",
      },
      {
        kind: "new",
        text: "Ports is a tree: every listening port under what holds it, grouped into Projects, Other containers and Other apps, with the branches to ports reachable from your network in amber and those to healthy containers' ports in green. Stopping what a project runs is on its page and on Running.",
      },
      {
        kind: "changed",
        text: "Containers is shorter: a stack with nothing running folds to one line with when it stopped and Start, a running container's uptime, CPU and memory sit under its state, and filters only show when they have something.",
      },
      {
        kind: "fixed",
        text: "A background service that happened to start in a project's folder (a tool's daemon, say) no longer shows as that project's on Ports.",
      },
      {
        kind: "security",
        text: "Running Workbench from source (npm run dev or npm start), it now listens on 127.0.0.1:3210, so only this computer can reach it. Before, it listened on every network interface at port 3000, where another machine on your network could use its API. The desktop app was already local-only.",
      },
      {
        kind: "new",
        text: "Add more project folders in Preferences, like a game launcher's library folders: every folder in one becomes a project. When two folders have a project with the same name, the second shows with its folder's name added, like amplen (repo).",
      },
      {
        kind: "new",
        text: "Recently opened on the Dashboard: the last five projects you opened, under the calendar, one click to go back. The same list in the desktop app and from source.",
      },
      {
        kind: "new",
        text: "The Dashboard's Alerts card says branch trouble in plain words (\"4 commits to push, 6 to pull · needs a rebase\"), and a row that needs more than a click has Fix, which opens that project's Alerts card.",
      },
      {
        kind: "new",
        text: "A project's container logs are in a drawer along the bottom of its page, on every tab. Click the bar to open it, or drag it up to the height you want; it stays that way as you move between projects.",
      },
      {
        kind: "changed",
        text: "A project's page is simpler: three tabs instead of seven. Details has the project on the left (GitHub's CI and pull requests for a GitHub repo, where you left off, Alerts only when something needs fixing, and the dev environment) and your notes and todos on the right. Code has changed files and history; README has the README. Status shows once, in the title, with the project's folder and repo link under it.",
      },
      {
        kind: "changed",
        text: "The Dashboard's Running list names each running container, with its health and its own ports.",
      },
      {
        kind: "changed",
        text: "The sidebar is just your pages now. The button at its bottom right collapses it to icons and back (on small screens, ☰ at the top left opens it), and the version number sits in a small bar along the bottom of the window: click it for these notes.",
      },
      {
        kind: "changed",
        text: "The top bar is simpler: the project dropdown is gone, since it opened the same list as search. The search box (or ⌘K, or /) goes to any project or page.",
      },
      {
        kind: "changed",
        text: "Pages with clearer names, all saying what they list: Needs attention is now Alerts, CI is Checks, and Activity is Commits. Search still finds them by their old names.",
      },
      {
        kind: "changed",
        text: "The Running page is gone: the Dashboard shows what's running, with each container's health and ports, a project's page has its stacks, logs and Stop, and Ports has every port. The Dashboard itself is the workbench logo, top left, rather than a sidebar item.",
      },
      {
        kind: "changed",
        text: "A project's page has one address, ?p=<name>, whichever page you opened it from; Back still returns there.",
      },
      {
        kind: "changed",
        text: "The Dashboard leads with what to do next: every open issue as one line with its one action (Pull, Checks, Review, Logs, editor, terminal), failures first, then what's running and your open todos. It says when GitHub or a fetched branch may be out of date, and points out anything left running for days.",
      },
      {
        kind: "changed",
        text: "The app now calls itself Workbench, with a capital W, in its window title, setup, dialogs and messages.",
      },
      {
        kind: "changed",
        text: "A new icon: a dashboard of project tiles with a green status light, in the Dock or taskbar, the top bar and the browser tab.",
      },
      {
        kind: "changed",
        text: "A fresh look for buttons, tabs, menus, filters and badges, in every theme. Button tips also show when you reach a button with the keyboard, and a page's actions sit at the right end of its title bar.",
      },
      {
        kind: "changed",
        text: "The Matrix, Cyberpunk and Crypto themes are gone for now. If you were using one, Workbench switches to Light.",
      },
      {
        kind: "fixed",
        text: "A parked project now comes back as soon as its issues change. Before, if the same issues returned later, the old park kept hiding them.",
      },
      {
        kind: "fixed",
        text: "The Ports page now shows your listening ports. In 0.1.4 it showed the Containers page instead.",
      },
      {
        kind: "security",
        text: "Workbench's local API refuses any write that isn't JSON before it reaches a feature, so a website you visit can't send it commands even when Workbench runs from source.",
      },
    ],
  },
  {
    version: "0.1.4",
    date: "2026-11-10",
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
