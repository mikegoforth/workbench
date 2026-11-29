# Using Workbench

## Pages

- **Dashboard** (the workbench logo, top left): what needs you, in one column, with a calendar of work done on the right. **Do next** lists every open issue as one line with the one thing to do about it (Pull, Push, Checks, Review, Logs, open the editor or a terminal, or see exposed ports; a diverged branch is rebased from Alerts), failures first; when a branch that's only behind was last fetched over an hour ago, the action is Fetch, so you pull on fresh numbers; a diverged branch (commits to push and to pull) needs a rebase, so its row has **Fix**, which opens that project's page at its Alerts card, where Rebase is. The card is titled **Alerts** when it lists something (**View all** opens the Alerts page) and says all clear when it doesn't. **Checks** opens the Checks page at that project, and **Fix** (whenever anything's listed) opens Alerts. **Running** (when something is) lists each project's running containers with a health dot and their ports (amber when open to your network), and flags anything up for more than a day with no commits since, with Stop. **Open todos** (when there are some) can be ticked off in place. **Recently opened**, under the calendar, lists the last five projects you opened, with when. Below that, a compact **Cleanup** tile shows how much space you can reclaim (Docker and project folders), with git leftovers, stale projects and archived projects; **Review** opens Cleanup, and the archived count opens Archived. It measures when you first open the Dashboard and keeps the totals for a few minutes. The calendar puts a dot on each day you committed (across every project, from local git) and lists the chosen day's commits in order; **Today** brings it back to today, and **Last work** jumps to the most recent day you committed. On wide screens a busy day's list scrolls inside the calendar.
- **Projects**: one table of every project, a line each: its status and name (with what needs you, if anything, underneath), its git state (branch, commits to push or pull, changed files; zeros left out), CI when it has checks, and when it was last updated. The ⋮ menu opens it in your editor, terminal or file manager, and has the rest of its actions. You can filter, sort (the status icon at the top sorts by what needs you first) and hide projects. **Mine** keeps the projects you've committed to (by each repo's own git email), and the **Author** menu lists everyone who has, from each project's last 1000 commits, with how many projects each; search matches authors' names and emails too.
- **Containers**: every Docker container on this computer, as compose stacks grouped by state. Stacks with a problem (unhealthy, restarting, recently exited with an error) come first, with a red edge. Running stacks are cards: a line per container with its health and uptime, its published ports (click one to open it), and CPU and memory (sampled every 20 seconds), plus Restart and Stop for the stack. Stopped stacks are one line each (how many containers, when the last one stopped, and Start); open one to see its containers. Containers that belong to no project are listed last under Other containers; you can Stop or Remove those one at a time after confirming (Remove keeps volumes), or copy a `docker logs` command for those that are up or failed. Right-click a container to copy its name, ID or image.
- **Ports**: every TCP port listening on this computer and what holds it: a project's dev server or script, a Docker container (with its project and stack), or another process (name and pid), with how long it's been up. They're drawn as a tree: Projects, Other containers and Other apps, then what holds each port, then the ports; branches to a port reachable from your network are amber (with a globe), and branches to a port a healthy container holds are green (with a check), unless that port is reachable from your network too. A branch higher up is green only when every port under it is a healthy container's. Hover or focus a port for its details; click a project to open it. Filter by port, project, container or process, by owner type, or to what's open to your network. A process started in a project's folder counts for that project, unless it's a background service that only started there (it detached, so macOS is its parent), like a tool's daemon. On macOS and Linux, other users' processes (system services) need admin rights to see.
- **Alerts**: failing CI, merge conflicts, review requests, branches behind or ahead, and failing containers (unhealthy, crash-looping, or exited with an error). Park a project to acknowledge its issues until they change.
- **Checks**: CI across your GitHub repos: each project's checked-out branch, each repo's default branch, and your open pull requests (a PR whose branch you have checked out shows once). Only what isn't passing is listed, failing first, then still running, with a count of the rest. Each failed GitHub Actions run shows its failed jobs, its log right on the page (**Log**), and **Re-run failed**, which re-runs only the failed jobs on GitHub. GitHub keeps logs for 90 days and re-runs workflows only within 30 days of the first run, so older runs say so instead. Checks from other CI link to their own page. The page rechecks every 30 seconds while anything runs; the sidebar count is how many are failing. Needs `gh auth login`.
- **Pull requests**: every open pull request across GitHub that's waiting on your review (asked of you or a team you're on), opened by you, or assigned to you, with draft, checks, review decision and when it was last updated. Each links to GitHub, and to the project's page when you have the repo locally. The sidebar count is how many wait on your review. Needs `gh auth login`.
- **Commits** and **Todos**: the latest commit in each project, grouped by day, and todos from every project.
- **Cleanup** (under Utilities): what takes space or clutters, and a way to clear it.
  - **Measured ahead of time.** Workbench measures in the background a few seconds after it opens, so the page opens with its numbers; the title says when they were measured, and older numbers are renewed in the background while you look ("Updating…").
  - **The overview** leads with the space you can reclaim: rings show how it splits between Docker build cache, unused images and volumes, stopped containers, dependencies and build output. The list beside them gives each kind's size and share, in the rings' order; click one to focus it, then **Review**. Below that are a card each for Docker, Project folders, Git and Stale projects, and the projects holding the most space (click a bar for that project's folders).
  - **Review and clean up** lists every category on the left, with its size and a tick for all of it, and the chosen category's items on the right. The bar along the bottom adds up what's ticked across every category. **Select recommended** ticks the safe picks: build cache, untagged images and merged branches. **Clean up** asks first, listing exactly what goes and anything to know, such as a compose stack's named volume holding its data.
  - **Project folders** are only ones a project can make again (`node_modules`, `.next`, build output, caches), and in a git repo only folders git ignores entirely. Each says what brings it back (`pnpm install`, the next build). A running project's folders are never removed, and neither is Workbench's own folder.
  - **Git** lists local branches already merged into the default branch (here or on GitHub), branches whose remote branch was deleted (usually a squash-merged pull request; these may hold commits that were never pushed), and stashes. The checked-out branch, the default branch, long-lived ones like `develop` and branches checked out in another worktree are never listed.
  - **Stale projects** (git projects with no commits in 3 months that you haven't opened lately) are **archived** or hidden. Any project can also be archived on its own with **Archive…** in its ⋮ menu, right-click menu or page menu, which says what's kept before it starts. Archiving puts a project into one `.tar.gz` in `.archived` in your projects folder, with its history, uncommitted work and `.env` files but not what it can rebuild. The archive is read back and checked before the folder is removed.
- **Archived** (under Utilities): the projects you've archived, shown like a folder in Finder or File Explorer. The toolbar has the folder's path, sorting (Name, Size, Date or Path, with the arrow flipping the order) and search (✕ or Esc clears it); below it, a grid of zipped folders, each with its name, size, age and where it was; along the bottom, a status bar with how many there are and their size, or the selected one's details. Click one to select it (**Restore…** and the delete button appear in the toolbar), double-click it or press Enter to restore it, press Delete to delete its archive, or right-click it for both; the arrow keys move the selection. Restoring and deleting both ask first. Restore puts the project back where it was, notes and todos included; Delete removes the archive for good.
- **A project's page**, in three tabs, Details, Code and README (a folder that isn't a git repo has no Code tab):
  - Under the project's name, on every tab: its folder, and its repo on GitHub (or wherever it's hosted) as a link, or that it isn't a git repository.
  - Details: on the left, the project: for a GitHub repo, its CI, open pull requests and issues, failing checks and the open pull requests themselves (cached; refresh asks GitHub again); where you left off (branch, uncommitted work, upstream, stashes, last commit; git projects), what needs attention (only when something does, including setup problems that could stop Start, with their fixes), and the dev environment (every compose stack with per-stack Start/Stop/Restart). On the right, yours: notes and todos (below the rest on narrower windows). Start and Stop for the whole project are in the title bar.
  - Code (git projects): changed files, then history (commits, branches and stashes).
  - Container logs: a drawer along the bottom of the page, on every tab, when the project has containers. Click its bar to open or close it, drag the bar to set its height (or use the arrow keys on it). It stays open, at the height you left it, as you move between projects.
  - README: the project's README, rendered.
  - A Logs button elsewhere opens the project with the logs drawer open, and the `tab=` link names from before (`logs`, `changes`, `history`, `github`, `dev`) still work.
- **Account menu** (your avatar, top right): the GitHub account `gh` is signed in to, and the settings: Preferences, Color theme, Projects folder, Hidden projects, and Setup when a tool needs fixing (a dot on the avatar says so). Setup is also in search, and you can rerun it any time.

**Refreshing.** There's one refresh button, in the top bar (Cmd+R in the desktop app). It rescans every project and reloads the page you're on: containers and their CPU and memory, ports, pull requests and checks, Cleanup's scan, and a project's GitHub details. Most pages also keep themselves up to date on a timer.

## Keyboard

| Keys | Action |
| --- | --- |
| `⌘K` (`Ctrl K` on Windows and Linux) or `/` | Search |
| `J` / `K` or arrows | Move through projects |
| `Enter` | Open the selected project |
| `Esc` | Go back |
| `O` / `T` / `S` / `G` | On a project page: open in your editor / terminal (VS Code and Terminal unless changed in Preferences), Start, open on GitHub |

**Right-click** a project on the Projects page, a port on Ports, or a container for a menu of what you can do with it, with the same icons as the ⋮ menus. A project's menu has Open, Open in your editor, terminal or Finder (File Explorer on Windows, your file manager on Linux), the ⋮ menu's actions and Copy Path. A port's has Open in Browser, Copy Address, Copy Port and its project. A container's copies its name, ID or image. In a browser, Shift-right-click shows the browser's own menu, and so does right-clicking selected text.

## Preferences

**Preferences** (in the account menu) sets:

- **Project folders**: the folders that hold your projects, like a game launcher's library folders. The main one (see below) is listed first, with **Change**; **Add folder** adds another, and every folder in it becomes a project too. A folder can't be inside, or hold, one already listed. When two folders have a project with the same name, the first one listed keeps the plain name (and its notes, todos and settings) and the other shows with its folder's name added, like `amplen (repo)`; its page shows its full path under the title. **Remove** stops showing a folder's projects and never touches the folder.
- **Editor**: where Open in …, the `O` key and changed files open a project. VS Code by default; or Cursor, Zed, Windsurf, Sublime Text, IntelliJ IDEA or WebStorm. Only editors found on this computer are listed (press **Check again** after installing one).
- **Terminal**: what the `T` key and Open in Terminal open, in the project's folder. macOS: Terminal (default), iTerm2, Warp or Ghostty. Linux: Automatic (default: `$TERMINAL`, else the first terminal found), or one you pick, such as GNOME Terminal, Konsole or kitty. Windows: Windows Terminal (default; a Command Prompt if it isn't installed) or Command Prompt.
- **Appearance**: the color theme (see below).
- **Dashboard calendar**: Work done (the default) or Off.
- **Rescan projects**: scan the project folders again every 30 seconds, minute or 5 minutes while Workbench is open, or only when you press refresh in the top bar (the default).

The editor, terminal and rescan interval are saved in `settings.json` as names from a fixed list, never as paths or commands. If the chosen editor or terminal is uninstalled, opening says so rather than using another.

## The desktop app

**Menu-bar icon.** Workbench puts an icon in the macOS menu bar (the notification area on Windows and Linux). Its menu has **Open Workbench**; the number of alerts, when there are any, which opens Alerts; what's running, with **Open** and **Stop** for each project; **Preferences…**, **Back Up Settings and Todos…**, **Restore from Backup…**, the update step (**Check for Updates…**, **Restart to Update**, or **Download** for a build that can't install updates itself), **Open at Login** (macOS and Windows) and **Quit Workbench**. The Dock icon (macOS) shows the alerts count too. The icon changes to an up arrow when an update is waiting. On Windows, clicking it opens Workbench and right-clicking opens the menu. Preferences and the backup items are also in the **Workbench** menu (**File** on Windows and Linux), in case the icon is hidden, say behind a MacBook's notch.

**Updates.** When a new version is ready to install (or, for a build that can't install updates, when it's out), a dialog shows what's new in it, with **Restart to update** or **Download**. It opens once per version. **Later** puts it away; **Update ready** in the bar at the bottom of the window brings it back, and shows the download's progress while it runs. An update that's downloaded installs when you quit if you don't restart first.

**Backups.** **Back Up Settings and Todos…** saves your settings (project folders, hidden projects, preferences) and every project's notes and todos to one `.json` file you choose. It doesn't include the projects themselves. **Restore from Backup…** asks before replacing anything, and first saves what you have to `backups/` in the data folder (see below), so restoring that file goes back. A file that isn't a Workbench backup is refused, and a restored file only keeps what Workbench itself would save.

## Color themes

**Color theme** in the account menu (or **Change theme** in Preferences) opens the theme picker: **Light**, **Paper** (warm, low-glare), **Dark**, **Dimmed** (soft slate), **High contrast light** and **High contrast dark**, or **Follow system** (Light or Dark, as the system is set). Arrow keys preview each theme across the whole app; `Enter` or a click keeps it and `Esc` puts the previous one back. The choice is remembered on this computer.

## What the actions do

- **Start** runs `docker compose up -d` if the project root has a compose file, then its `dev` (or `start`) script. Processes run detached, so they keep running when Workbench restarts or updates.
- **Stop** stops that process and every running container of the project's compose stacks, however they were started.
- **Pull** is `git pull --ff-only`, so it never merges. Fetch runs on its own when a project's last fetch is over 15 minutes old. **Pull all** on the Dashboard does this for every project that's only behind, one after another.
- **Rebase** is for a branch that's both ahead and behind (diverged). It first shows the commits coming in and the ones of yours that will be replayed, then runs `git pull --rebase`. It refuses with uncommitted changes (untracked files are fine) or local merge commits, and if it stops for any reason, such as a conflict, it backs out with `git rebase --abort` and says why, so the branch is exactly as it was. For 15 minutes afterwards, **Undo rebase** puts the branch back, as long as it hasn't moved since.
- **Push** shows the commits it will send, then runs `git push`; a branch never pushed goes to `origin` and starts tracking it. It's never forced: if the remote has moved on, or the branch is protected, the push is refused and Workbench says what to do instead.
- A stack whose compose project name is already used by another folder won't start, because Compose would take over the other folder's containers.

## The projects folder

Every folder directly inside it is a project. It's the main one of your project folders; add more in Preferences. When you run Workbench from source, its own checkout is left out. The folder is, in order of precedence:

1. The one chosen in setup or under **Projects folder** in the account menu.
2. `WORKBENCH_PROJECTS_DIR`, if set (e.g. `WORKBENCH_PROJECTS_DIR=~/code npm run dev`).
3. `~/Projects`.

If the folder doesn't exist, setup scans your home folder for git repos and suggests the folders that hold them, most GitHub repos first. The scan skips `~/Library`, `~/Desktop`, `~/Downloads`, media folders, hidden folders and `node_modules`. It goes four levels deep, and stops after 25,000 folders or 8 seconds.

## Where data is stored

Everything Workbench saves is in its data folder, shared by `npm run dev` and the desktop app: `~/Library/Application Support/workbench/data/` on macOS, `~/.config/workbench/data/` on Linux (or under `$XDG_CONFIG_HOME`), and `%APPDATA%\workbench\data\` on Windows. Set `WORKBENCH_DATA_DIR` to use another folder.

- `settings.json`: projects folder, hidden and parked projects, when setup was finished, and your editor, terminal and rescan preferences
- `notes.json`: notes and todos
- `dev/`: dev environment and script logs, plus the process ID of each running process
- `backups/`: what you had before each restore from a backup (desktop app)

The desktop app's own log is `~/Library/Logs/workbench/main.log` on macOS `~/.config/workbench/logs/main.log` on Linux, and `%APPDATA%\workbench\logs\main.log` on Windows.
