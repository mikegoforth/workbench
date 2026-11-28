# Using Workbench

## Pages

- **Dashboard**: what needs you, in one column. **Do next** lists every open issue as one line with the one thing to do about it (Pull, Rebase, Push, Checks, Review, Logs, open the editor or a terminal, or see exposed ports), failures first; when a branch's ahead/behind is from a fetch over an hour old, the action is Fetch, so you decide on fresh numbers. **Checks** opens the CI page at that project. **Running** (when something is) flags anything up for more than a day with no commits since, with Stop. **Open todos** (when there are some) can be ticked off in place.
- **Projects**: one table of every project, with status, branch, ahead/behind, uncommitted changes, CI and issues. You can filter, sort and hide projects.
- **Running**: everything running for any project, including compose stacks started outside Workbench, in five views. **Map** (the default) shows each project's processes on this computer beside its containers, with arrows for compose `depends_on`, failures explained in plain words, and every localhost port they hold, flagging ones reachable from your network. **Cards** is one card per project; **Monitor** charts CPU and memory while the page is open; **Inspector** explains one process or container; **Logs** shows every stream side by side and lines up the latest error across them. Stop or restart from here.
- **Containers**: every Docker container on this computer, grouped by project and compose stack, with health, published ports, uptime, and CPU and memory (sampled every 20 seconds). Problems (unhealthy, restarting, recently exited with an error) come first. Start, Stop or Restart a project's stacks, or open its Logs tab. Containers that belong to no project are listed under Other containers; you can Stop or Remove those one at a time after confirming (Remove keeps volumes), or copy a `docker logs` command for them.
- **Ports**: every TCP port listening on this computer and what holds it: a project's dev server or script, a Docker container (with its project and stack), or another process (name and pid), with how long it's been up. Ports open beyond localhost are flagged. Filter by port, project or process, or by owner type. Likely web ports have an Open link; Stop is offered only for what Workbench runs (a project's dev environment or script, or a compose stack in a project), never for other processes. On macOS and Linux, other users' processes (system services) need admin rights to see.
- **Needs attention**: failing CI, merge conflicts, review requests, branches behind or ahead, and failing containers (unhealthy, crash-looping, or exited with an error). Park a project to acknowledge its issues until they change.
- **CI**: checks across your GitHub repos: each project's checked-out branch, each repo's default branch, and your open pull requests (a PR whose branch you have checked out shows once). Only what isn't passing is listed, failing first, then still running, with a count of the rest. Each failed GitHub Actions run shows its failed jobs, its log right on the page (**Log**), and **Re-run failed**, which re-runs only the failed jobs on GitHub. GitHub keeps logs for 90 days and re-runs workflows only within 30 days of the first run, so older runs say so instead. Checks from other CI link to their own page. The page rechecks every 30 seconds while anything runs; the sidebar count is how many are failing. Needs `gh auth login`.
- **Pull requests**: every open pull request across GitHub that's waiting on your review (asked of you or a team you're on), opened by you, or assigned to you, with draft, checks, review decision and when it was last updated. Each links to GitHub, and to the project's page when you have the repo locally. The sidebar count is how many wait on your review. Needs `gh auth login`.
- **Activity** and **Todos**: the latest commit in each project, grouped by day, and todos from every project.
- **A project's page**:
  - Details: notes and todos, git and CI state, what needs attention, and changed files.
  - Dev environment: Start/Stop, setup checks, every compose stack with per-stack Start/Stop/Restart, and package.json scripts.
  - Logs: merged output from the project's containers.
  - History, GitHub and README tabs.
- **Account menu** (your avatar, top right): the GitHub account `gh` is signed in to, and the settings: Preferences, Color theme, Projects folder, Hidden projects, and Setup when a tool needs fixing (a dot on the avatar says so). Setup is also in search, and you can rerun it any time.

## Keyboard

| Keys | Action |
| --- | --- |
| `⌘K` (`Ctrl K` on Windows and Linux) or `/` | Search |
| `J` / `K` or arrows | Move through projects |
| `Enter` | Open the selected project |
| `Esc` | Go back |
| `O` / `T` / `S` / `G` | On a project page: open in your editor / terminal (VS Code and Terminal unless changed in Preferences), Start, open on GitHub |

## Preferences

**Preferences** (in the account menu) sets:

- **Editor**: where Open in …, the `O` key and changed files open a project. VS Code by default; or Cursor, Zed, Windsurf, Sublime Text, IntelliJ IDEA or WebStorm. Only editors found on this computer are listed (press **Check again** after installing one).
- **Terminal**: what the `T` key and Open in Terminal open, in the project's folder. macOS: Terminal (default), iTerm2, Warp or Ghostty. Linux: Automatic (default: `$TERMINAL`, else the first terminal found), or one you pick, such as GNOME Terminal, Konsole or kitty. Windows: Windows Terminal (default; a Command Prompt if it isn't installed) or Command Prompt.
- **Appearance**: the color theme (see below).
- **Rescan projects**: scan the projects folder again every 30 seconds, minute or 5 minutes while Workbench is open, or only when you press Rescan (the default).

The editor, terminal and rescan interval are saved in `settings.json` as names from a fixed list, never as paths or commands. If the chosen editor or terminal is uninstalled, opening says so rather than using another.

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

Every folder directly inside it is a project. When you run Workbench from source, its own checkout is left out. The folder is, in order of precedence:

1. The one chosen in setup or under **Projects folder** in the account menu.
2. `WORKBENCH_PROJECTS_DIR`, if set (e.g. `WORKBENCH_PROJECTS_DIR=~/code npm run dev`).
3. `~/Projects`.

If the folder doesn't exist, setup scans your home folder for git repos and suggests the folders that hold them, most GitHub repos first. The scan skips `~/Library`, `~/Desktop`, `~/Downloads`, media folders, hidden folders and `node_modules`. It goes four levels deep, and stops after 25,000 folders or 8 seconds.

## Where data is stored

Everything Workbench saves is in its data folder, shared by `npm run dev` and the desktop app: `~/Library/Application Support/workbench/data/` on macOS, `~/.config/workbench/data/` on Linux (or under `$XDG_CONFIG_HOME`), and `%APPDATA%\workbench\data\` on Windows. Set `WORKBENCH_DATA_DIR` to use another folder.

- `settings.json`: projects folder, hidden and parked projects, when setup was finished, and your editor, terminal and rescan preferences
- `notes.json`: notes and todos
- `dev/`: dev environment and script logs, plus the process ID of each running process

The desktop app's own log is `~/Library/Logs/workbench/main.log` on macOS `~/.config/workbench/logs/main.log` on Linux, and `%APPDATA%\workbench\logs\main.log` on Windows.
