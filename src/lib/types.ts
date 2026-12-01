import type { Preferences, StoredPreferences } from "./preferences";

export interface ProjectInfo {
  name: string;
  path: string;
  isGitRepo: boolean;
  branch?: string;
  lastCommitMessage?: string;
  lastCommitDate?: string;
  lastCommitAuthor?: string;
  /** Who has committed lately (the last 1000 commits on its branch), most commits first. */
  authors?: CommitAuthor[];
  uncommittedChanges?: number;
  untrackedFiles?: number;
  aheadBehind?: { ahead: number; behind: number };
  /** Web page of the repo's remote (origin, else the first remote), if hosted. */
  repoUrl?: string;
  /** The repo has at least one remote, so Fetch/Pull make sense. */
  hasRemote?: boolean;
  /** When `git fetch` last ran (FETCH_HEAD's mtime); ahead/behind is only this fresh. */
  lastFetchedAt?: string | null;
  /** Conditions the owner parked (acknowledged); the strip stays in Quiet until they change. */
  parkedFingerprint?: string;
  notes?: string;
  todos?: TodoItem[];
  /** Hidden from the dashboard's main lists (see data/settings.json). */
  hidden?: boolean;
  /** Changed and untracked files from `git status` (capped; see filesTruncated). */
  files?: ChangedFile[];
  /** How many more changed files exist beyond `files`. */
  filesTruncated?: number;
}

/** One line of `git status`. `index`/`workingDir` are git's X/Y status codes. */
export interface ChangedFile {
  path: string;
  /** Original path, for renames. */
  from?: string;
  index: string;
  workingDir: string;
}

/** A check that the project is ready to run (deps, env, Node version, compose). */
export interface SetupCheck {
  id: string;
  level: "ok" | "warn" | "info";
  title: string;
  detail?: string;
  /** One-click fix offered with this check. */
  action?:
    | { kind: "install"; label: string }
    | { kind: "open"; label: string; file: string };
}

export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
  createdAt: string;
}

/** One service of a compose stack: its container, or "not created" if it has none yet. */
export interface DevService {
  name: string;
  /** Container name; null when the service has no container yet. */
  container: string | null;
  /** Full container id (what CPU and memory samples are keyed by); null with no container. */
  containerId: string | null;
  /** Docker container state ("running", "exited", "restarting"…) or "not created". */
  state: string;
  /** The container's health check, if it has one. */
  health: "healthy" | "unhealthy" | "starting" | null;
  /** Exit code of an exited container. */
  exitCode: number | null;
  /** The kernel killed it for using too much memory. */
  oomKilled: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  /** Host ports published by this service. */
  ports: number[];
  /** The ones of `ports` published beyond this machine (all interfaces or a non-loopback address). */
  exposedPorts: number[];
  image: string | null;
  /** Services of the same stack it depends on (compose `depends_on`); empty when none or unknown. */
  dependsOn: string[];
  /** Memory limit set in the compose file (`mem_limit` or `deploy.resources.limits.memory`), in bytes; null if none. */
  memoryLimit: number | null;
}

/** A compose project (stack) that belongs to a workbench project. */
export interface ComposeStack {
  /** Compose project name; also how actions address the stack. */
  name: string;
  /** Folder it runs from, relative to the project ("" for the project root). */
  dir: string;
  /** Compose files, relative to `dir`. */
  files: string[];
  services: DevService[];
  /** Start (the dev environment) brings this one up: the compose file at the project root. */
  primary: boolean;
  /** Its compose files are on disk, so Start runs `docker compose up -d`; otherwise it restarts the existing containers. */
  fromFiles: boolean;
  /** `docker compose config` failed for it. */
  error: string | null;
  /**
   * Another folder (relative to the projects folder) has containers under the same
   * compose project name; starting this one would take them over.
   */
  conflict: string | null;
}

export type DockerState = "running" | "stopped" | "missing" | "error";

export interface DockerDaemon {
  state: DockerState;
  message: string | null;
  /** The app workbench can launch to start the daemon, if one is installed. */
  app: "Docker" | "OrbStack" | null;
  /**
   * When it's stopped and there's no app to launch (Docker Engine on Linux):
   * the command that starts it, for the user to run in a terminal.
   */
  startCommand?: string;
}

/** A container that needs a look: unhealthy, crash-looping, or exited with an error. */
export interface ContainerProblem {
  stack: string;
  service: string;
  kind: "unhealthy" | "restarting" | "exited" | "oom";
  exitCode: number | null;
}

/** One container on the Containers page (/api/containers). */
export interface ContainerRow {
  /** Full container id. */
  id: string;
  name: string;
  image: string;
  /** Docker's state: running, exited, restarting, paused, created, dead. */
  state: string;
  health: DevService["health"];
  exitCode: number | null;
  oomKilled: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  /** Host ports it publishes on localhost. */
  ports: number[];
  /** Compose service, if Compose created it. */
  service: string | null;
  /** Why it needs a look, by the same rules as Alerts; null if it doesn't. */
  problem: ContainerProblem["kind"] | null;
}

export interface ContainerStackGroup {
  /** Compose project name; null for containers Compose didn't create. */
  name: string | null;
  /**
   * Where it runs from: for a project's stack, the folder relative to the
   * project ("" for its root), as the stack actions expect; for other
   * containers, the folder with the home folder shortened to ~ (null if unknown).
   */
  dir: string | null;
  containers: ContainerRow[];
}

export interface ContainerGroup {
  /** The workbench project; null for containers that belong to none. */
  project: string | null;
  stacks: ContainerStackGroup[];
}

export interface ContainersList {
  docker: DockerDaemon;
  /** Problems first, then groups with something running, then by name; "no project" last among equals. */
  groups: ContainerGroup[];
}

/** CPU and memory of a running container, from `docker stats --no-stream`. */
export interface ContainerUsage {
  /** Percent of one CPU (can pass 100 on several cores); null if Docker didn't say. */
  cpu: number | null;
  /** Bytes in use and the container's limit (the machine's memory when unlimited). */
  memory: number | null;
  memoryLimit: number | null;
}

export interface ContainersUsage {
  /** When it was measured. */
  at: string;
  /** By full container id; running containers only. */
  usage: Record<string, ContainerUsage>;
  error: string | null;
}

/** One line of container output (/api/docker/logs). */
export interface ContainerLogLine {
  ts: string;
  /** Container name. */
  container: string;
  service: string;
  stream: "out" | "err";
  text: string;
}

export interface ContainerLogs {
  containers: { name: string; service: string; stack: string; state: string; health: DevService["health"] }[];
  lines: ContainerLogLine[];
  docker: DockerDaemon;
}

/** A project's local dev environment, as returned by /api/dev. */
export interface DevStatus {
  /** Commands Start runs, in order. Empty when nothing runnable was found. */
  steps: string[];
  /** Why the plan differs from the obvious one, if it does. */
  note: string | null;
  /** True if the dev process or any compose container is running. */
  running: boolean;
  /** True if the process started by Start (or Install) is still alive. */
  processRunning: boolean;
  /** What that process is doing, or null if nothing we started is running. */
  task: "dev" | "install" | null;
  /** Readiness checks: dependencies, env vars, Node version, compose file. */
  checks: SetupCheck[];
  startedAt: string | null;
  /** Compose stacks in the project folder or its subfolders, however they were started. */
  stacks: ComposeStack[];
  /** The Docker daemon, as of this status. */
  docker: DockerDaemon;
  /** Set when Docker couldn't be queried (e.g. Docker Desktop isn't running) and the project uses it. */
  dockerError: string | null;
  /** Local URL the dev server printed, if it's running. */
  url: string | null;
  /** Last lines of output from Start/Stop. */
  log: string[];
}

// ---- Git history (/api/git) ----

export interface CommitSummary {
  hash: string;
  subject: string;
  author: string;
  date: string;
  /** False if not on the upstream branch yet; null when there's no upstream. */
  pushed: boolean | null;
}

export interface BranchSummary {
  name: string;
  current: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  /** The upstream branch was deleted on the remote. */
  gone: boolean;
  lastCommitDate: string;
}

export interface StashSummary {
  index: number;
  message: string;
  date: string;
}

export interface GitHistory {
  commits: CommitSummary[];
  branches: BranchSummary[];
  stashes: StashSummary[];
}

// ---- GitHub (/api/github) ----

/** GitHub's combined check state for a commit. */
export type CheckState = "SUCCESS" | "FAILURE" | "ERROR" | "PENDING" | "EXPECTED";

export interface PullRequestSummary {
  number: number;
  title: string;
  url: string;
  draft: boolean;
  author: string | null;
  updatedAt: string;
  branch: string;
  reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null;
  /** You (the gh login) are a requested reviewer. */
  reviewRequestedFromYou: boolean;
  checks: CheckState | null;
}

export interface GitHubStatus {
  /** owner/name */
  repo: string;
  /** The gh login these results are for. */
  viewer: string;
  openIssues: number;
  openPullRequests: number;
  /** Most recently updated open PRs (up to 10). */
  pullRequests: PullRequestSummary[];
  /** CI for the current branch's latest pushed commit; null if that branch isn't on GitHub. */
  ci: {
    branch: string;
    sha: string;
    url: string;
    state: CheckState | null;
    failing: { name: string; url: string | null }[];
    pending: number;
    total: number;
  } | null;
  /** Local branch name (or "HEAD" when detached). */
  branch: string;
  fetchedAt: string;
}

// ---- Pull requests (/api/pull-requests) ----

export interface PullRequestRow {
  /** owner/name */
  repo: string;
  /** https://github.com/owner/name */
  repoUrl: string;
  number: number;
  title: string;
  url: string;
  draft: boolean;
  author: string | null;
  updatedAt: string;
  reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null;
  /** CI on the PR's latest commit. */
  checks: CheckState | null;
}

export interface PullRequestList {
  items: PullRequestRow[];
  /** GitHub's count for the search, before PRs an earlier section shows are left out. */
  total: number;
  /** GitHub has more than one page of these. */
  truncated: boolean;
}

export interface PullRequests {
  /** The gh login these are for. */
  viewer: string;
  /** Review requested from you or a team you're in. */
  review: PullRequestList;
  /** Opened by you (minus any already under review). */
  authored: PullRequestList;
  /** Assigned to you (minus any listed above). */
  assigned: PullRequestList;
  /** Part of the result couldn't be read (e.g. an org that needs SSO); the rest is here. */
  warning: string | null;
  fetchedAt: string;
}

export type PullRequestsErrorReason = "missing" | "signed-out" | "rate-limited" | "failed";

// ---- Work done (/api/work) ----

/** One of your commits, for the Dashboard's calendar. */
export interface WorkEntry {
  project: string;
  /** Abbreviated hash. */
  hash: string;
  /** Author date, ISO 8601 with its offset. */
  at: string;
  subject: string;
  /** Author name (.mailmap applied). */
  author?: string;
  /** By the repo's own git identity. */
  mine?: boolean;
  /** The local branch git reached it from; a commit on several says one of them. */
  branch?: string;
}

export interface WorkLog {
  /** The start of the window asked for, ISO 8601. */
  since: string;
  /** Newest first. */
  entries: WorkEntry[];
  generatedAt: string;
}

// ---- Account (/api/account) ----

/** Who's using Workbench, for the account menu. */
export interface Account {
  /** github: the account gh is signed in to. git: gh isn't signed in; git's user.name. none: neither is set. */
  source: "github" | "git" | "none";
  /** GitHub username. */
  login: string | null;
  name: string | null;
  /** GitHub's avatar image (https://avatars.githubusercontent.com/…), when signed in. */
  avatarUrl: string | null;
}

// ---- CI (/api/ci) ----

/** A check that isn't passing. Passing, skipped and neutral checks are only counted. */
export interface CiCheck {
  name: string;
  state: "failing" | "pending";
  /** The check's page (GitHub, or the other CI's own site). */
  url: string | null;
  /** The GitHub Actions run behind it; null for other CI (commit statuses, other apps). */
  run: { id: number; workflow: string; url: string; createdAt: string } | null;
}

/** One commit whose CI the page shows: a branch's head, or an open PR of yours. */
export interface CiTarget {
  /** Stable id, e.g. "owner/name branch:main" or "owner/name pr:12". */
  key: string;
  kind: "branch" | "pr";
  /** owner/name */
  repo: string;
  /** The project folder the repo is checked out in, if any. */
  project: string | null;
  /** The branch (a PR's head branch). */
  branch: string;
  /** The repo's default branch. */
  isDefault: boolean;
  /** The branch checked out in the project folder. */
  checkedOut: boolean;
  /** For a PR, and for a branch whose head commit is also one of your open PRs. */
  pr: { number: number; title: string; url: string } | null;
  /** The commit's first line. */
  title: string;
  /** The commit's page on GitHub. */
  url: string;
  sha: string;
  committedAt: string;
  /** GitHub's combined state; null when the commit has no checks. */
  state: CheckState | null;
  /** Failing and still-running checks. */
  checks: CiCheck[];
  /** All checks on the commit, passing ones included. */
  total: number;
}

export interface CiStatus {
  /** The gh login these are for. */
  viewer: string;
  targets: CiTarget[];
  /** Part of the result couldn't be read; the rest is here. */
  warning: string | null;
  fetchedAt: string;
}

/** Why CI couldn't be loaded or acted on. "expired": GitHub no longer has the run's logs. "unknown-run": not a failing run in the latest CI. */
export type CiErrorReason = PullRequestsErrorReason | "expired" | "unknown-run";

/** A failed run's log, as `gh run view --log-failed` prints it, grouped by job and step. */
export interface CiLog {
  groups: { job: string; step: string; lines: string[]; /** Earlier lines left out. */ omitted: number }[];
}

// ---- Scripts (/api/scripts) ----

export interface ScriptStatus {
  pm: string;
  scripts: { name: string; command: string }[];
  /** The script Start runs; not runnable here so there aren't two copies. */
  devScript: string | null;
  /** The last script run from here. */
  current: string | null;
  running: boolean;
  /** Exit code of the last run, once it has finished; null if it was stopped. */
  exitCode: number | null;
  log: string[];
}

// ---- Board overview (/api/overview) ----

export interface OverviewEntry {
  /** Setup checks at warning level (dependencies, env vars, Node, compose). */
  warnings: { id: string; title: string }[];
  /** GitHub state for repos on github.com; null otherwise. */
  github: {
    /** Combined checks on the current branch's latest pushed commit. */
    ci: CheckState | null;
    ciUrl: string | null;
    openPullRequests: number;
    /** Open PRs where you are a requested reviewer. */
    reviewRequested: number;
  } | null;
}

export interface Overview {
  generatedAt: string;
  entries: Record<string, OverviewEntry>;
  /** Set when GitHub couldn't be queried; entries then have github: null. */
  githubError: string | null;
}

/** A project opened in Workbench, and when. */
export interface RecentProject {
  name: string;
  at: string;
}

export interface SettingsData {
  hiddenProjects: string[];
  /** Project name → fingerprint of the conditions that were parked. */
  parked: Record<string, string>;
  /** Absolute path of the folder scanned for projects; unset means the env var or ~/Projects. */
  projectsDir?: string;
  /** More folders of projects, added in Preferences (like a game launcher's extra library folders). Absolute paths. */
  extraProjectDirs?: string[];
  /** Projects opened in Workbench, most recent first (for the Dashboard's Recently opened). */
  recentProjects?: RecentProject[];
  /** When first-run setup was finished; unset means it hasn't been. */
  setupCompletedAt?: string;
  /** Editor, terminal and rescan interval, as ids from preferences.ts; unset ones use the defaults. */
  preferences?: StoredPreferences;
}

/** An editor or terminal as Preferences offers it. */
export interface AppOption {
  id: string;
  label: string;
  installed: boolean;
  /** A note under the name, e.g. which terminal Automatic opens. */
  detail?: string;
}

export interface AppChoices {
  /** Installed ones, plus the current choice even if it isn't (shown as not found). */
  offered: AppOption[];
  /** The rest of what workbench supports on this system, by name: none of them is installed. */
  missing: string[];
}

/** GET/PUT /api/preferences. */
export interface PreferencesInfo {
  platform: "mac" | "linux" | "windows" | "other";
  /** In effect: what's saved where it applies here, defaults for the rest. */
  preferences: Preferences;
  editors: AppChoices;
  terminals: AppChoices;
}

/** Something workbench needs installed on this machine (GET /api/requirements). */
export interface Requirement {
  id: "node" | "docker" | "git" | "gh" | "vscode";
  name: string;
  /** Nice to have: missing it never blocks setup. */
  optional?: boolean;
  /** What counts as installed, e.g. "22.12 or later". */
  need: string;
  ok: boolean;
  /** Installed version, if any. */
  found: string | null;
  detail: string;
  /** A command or step that fixes it, shown under the detail. */
  hint?: string;
  /** Where to get it. */
  help: { label: string; url: string }[];
}

export interface RequirementsResult {
  /** Every required (non-optional) one is installed. */
  ok: boolean;
  requirements: Requirement[];
}

// ---- System status (/api/system-status) ----

/** A status light: working, needs a look, failing, or not set up here. */
export type StatusState = "ok" | "warn" | "bad" | "off";

/** One check on the Status page. */
export interface StatusCheck {
  id: string;
  group: "connectivity" | "computer" | "workbench";
  name: string;
  state: StatusState;
  /** A few words: "Operational", "Signed in as octocat", "Not running". */
  summary: string;
  detail?: string;
  /** How long it took to answer, in ms. */
  ms?: number;
  /** When a rate limit resets (ISO), for the page to show in local time. */
  resetsAt?: string;
  /** What fixes it, when something does. */
  fix?: { kind: "link"; label: string; url: string } | { kind: "command"; command: string } | { kind: "start-docker" } | { kind: "page"; view: "preferences" | "folder"; label: string };
}

export interface SystemStatus {
  checkedAt: string;
  checks: StatusCheck[];
}

/** GET/PUT /api/projects-dir */
export interface ProjectsDirInfo {
  dir: string;
  /** `dir` with the home folder shortened to ~. */
  display: string;
  source: "settings" | "env" | "default";
  exists: boolean;
  defaultDisplay: string;
}

/** One folder of projects, as Preferences lists them (GET /api/project-folders). */
export interface ProjectFolderInfo {
  dir: string;
  /** `dir` with the home folder shortened to ~. */
  display: string;
  /** The main projects folder (set on the Projects folder page), listed first. */
  main: boolean;
  exists: boolean;
  /** How many of its folders are projects. */
  projects: number;
  /** How many of those are hidden from lists (so the sidebar's count is lower). */
  hidden: number;
  /** Its projects whose names an earlier folder already has, shown with the folder's name added. */
  renamed: { folder: string; name: string }[];
  /** Folders left out because even the labelled name was taken (vanishingly rare). */
  skipped: string[];
}

/** A folder holding git repos, found by GET /api/projects-dir/discover. */
export interface DiscoveredRoot {
  dir: string;
  display: string;
  /** Direct subfolders that are git repos, by name. */
  repos: string[];
  /** Of those, the ones with a GitHub remote, as owner/repo. */
  github: string[];
}

export interface DiscoveryResult {
  roots: DiscoveredRoot[];
  scannedDirs: number;
  /** The scan stopped at its folder or time limit, so some repos may be missing. */
  truncated: boolean;
  elapsedMs: number;
}

export interface NotesData {
  [projectName: string]: {
    notes: string;
    todos: TodoItem[];
  };
}

/** What holds a listening port. */
export type PortOwner =
  /** A process workbench started for a project (its dev environment, an install, or a script), or one of its children. */
  | { kind: "run"; project: string; slot: "dev" | "script"; task: "dev" | "install" | "script"; script: string | null }
  /** A Docker container publishing the port; `stackDir` is its compose folder relative to the project's; `health` its health check, if it has one. */
  | {
      kind: "container";
      project: string | null;
      container: string;
      image: string;
      stack: string | null;
      service: string | null;
      stackDir: string | null;
      health: "healthy" | "unhealthy" | "starting" | null;
    }
  /** Any other process; `project` when its working folder is in one (e.g. a dev server started in a terminal). */
  | { kind: "process"; project: string | null }
  /** workbench's own server. */
  | { kind: "self" };

export interface ListeningPort {
  port: number;
  /** Addresses it's bound to, as reported ("127.0.0.1", "::1", "*", "0.0.0.0", "::"). */
  addresses: string[];
  /** "loopback": this machine only; "network": all interfaces or a non-loopback address; null if unknown. */
  scope: "loopback" | "network" | null;
  pid: number | null;
  /** The process name, when it could be seen. */
  process: string | null;
  /** When the process (or container) started, when known. */
  startedAt: string | null;
  owner: PortOwner;
  /** http://localhost:<port> when it's likely a web server reachable on localhost. */
  url: string | null;
}

export interface PortsResult {
  ports: ListeningPort[];
  /** The tool that listed them; null if none could run. */
  source: "lsof" | "ss" | "netstat" | null;
  /** Why the list may be empty or incomplete. */
  error: string | null;
  /** A caveat about what couldn't be seen (other users' processes without admin rights). */
  note: string | null;
  scannedAt: string;
}

// ---- Syncing with the upstream (/api/git?view=compare) ----

export interface CommitLine {
  /** Abbreviated hash. */
  hash: string;
  subject: string;
  author: string;
}

/** What a pull would bring in and what a push would send, for a preview before either. */
export interface UpstreamCompare {
  /** The current branch; null when HEAD is detached. */
  branch: string | null;
  /** e.g. "origin/main"; null when the branch was never pushed. */
  upstream: string | null;
  /** Up to 20 of each, newest first; the counts are the full numbers. */
  incoming: CommitLine[];
  outgoing: CommitLine[];
  incomingCount: number;
  outgoingCount: number;
}

// ---- Cleanup (/api/cleanup) ----

/** A stopped container: clutter rather than space, but it pins its image and volumes. */
export interface CleanupContainer {
  id: string;
  name: string;
  image: string;
  state: string;
  /** Its own writable layer. */
  bytes: number;
  project: string | null;
  stack: string | null;
  /** When it stopped (approximate, from `docker ps`); null for one that never ran. */
  finishedAt: string | null;
}

/** An image no container uses, stopped ones included. */
export interface CleanupImage {
  /** Full id (sha256:…). */
  id: string;
  /** repo:tag names; none for a dangling image (an old build's leftover). */
  tags: string[];
  /** What removing it frees: the layers no other image shares. */
  bytes: number;
  createdAt: string | null;
}

/** A volume no container uses. */
export interface CleanupVolume {
  name: string;
  bytes: number;
  /** The compose stack that made it and its name there ("db-data"); null for a volume made outside Compose. */
  stack: string | null;
  volume: string | null;
  project: string | null;
  /** Made for one container with no name of its own (an image's VOLUME); usually safe to remove. */
  anonymous: boolean;
}

export interface CleanupDocker {
  docker: DockerDaemon;
  containers: CleanupContainer[];
  images: CleanupImage[];
  volumes: CleanupVolume[];
  /** Build cache no build is using: what `docker builder prune -a` frees. */
  buildCache: { bytes: number; entries: number };
  /** Docker answered but its disk report failed. */
  error?: string;
  /** When it was read, and whether a newer read is under way (lib/cleanupCache.ts). */
  measuredAt?: string;
  refreshing?: boolean;
}

export interface CleanupBranch {
  name: string;
  /** merged: in the default branch already. gone: its remote branch was deleted (often a squash-merged pull request), but its commits aren't in the default branch here. */
  kind: "merged" | "gone";
  lastCommitDate: string;
}

export interface CleanupStash {
  /** The stash's commit, so a removal can find it however the list has moved. */
  sha: string;
  message: string;
  date: string;
}

export interface CleanupGitProject {
  project: string;
  /** The branch merged ones are measured against ("main"); null when there's none to tell. */
  base: string | null;
  branches: CleanupBranch[];
  stashes: CleanupStash[];
}

export interface CleanupGit {
  projects: CleanupGitProject[];
  measuredAt?: string;
  refreshing?: boolean;
}

/** A folder a project can make again: dependencies, build output, caches. */
export interface CleanupFolder {
  project: string;
  /** Relative to the project, with "/" separators. */
  path: string;
  /** What it is ("Dependencies", "Next.js build"…). */
  kind: string;
  /** How it comes back ("npm install", "the next build"). */
  rebuild: string;
  bytes: number;
}

export interface CleanupDisk {
  folders: CleanupFolder[];
  measuredAt: string;
  refreshing?: boolean;
}

export type CleanupSection = "docker" | "git" | "disk" | "archived" | "summary";

/** What a removal did, item by item (items are named as the page shows them). */
export interface CleanupResult {
  removed: number;
  failed: { item: string; error: string }[];
}

/** A project archived into .archived/ in the projects folder (/api/cleanup?section=archived). */
export interface ArchivedProject {
  /** The archive's file name, which is how requests name it. */
  file: string;
  /** The project it was. */
  project: string;
  /** Where it was (~ for the home folder); null if not recorded. */
  from: string | null;
  bytes: number;
  archivedAt: string;
}

export interface ArchiveList {
  archives: ArchivedProject[];
  /** Where they're kept, as shown to the user. */
  dir: string;
}

/** The Cleanup page in a few numbers, for the Dashboard's tile (/api/cleanup?section=summary). */
export interface CleanupSummary {
  /** Docker's leftovers plus the project folders. */
  bytes: number;
  /** Null when Docker isn't running (or can't say). */
  docker: number | null;
  folders: number;
  /** Merged and remote-deleted branches, and stashes. */
  gitItems: number;
  archives: number;
  /** When the oldest of its parts was read, and whether newer reads are under way. */
  measuredAt?: string;
  refreshing?: boolean;
}

/** Someone who committed to a project (recent history on its branch, .mailmap applied). */
export interface CommitAuthor {
  name: string;
  email: string;
  commits: number;
  /** The repo's own git identity (user.email, else user.name): you. */
  me?: boolean;
}
