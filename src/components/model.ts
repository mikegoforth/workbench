import type { StripState } from "@/lib/attention";
import type { Status } from "@/lib/status";
import type { DockerDaemon, Overview, ProjectInfo, TodoItem } from "@/lib/types";

/** Pages in the left nav. */
export type View = "dashboard" | "projects" | "containers" | "ports" | "attention" | "ci" | "pulls" | "activity" | "todos" | "cleanup" | "archived" | "status" | "hidden" | "preferences" | "folder" | "setup";

/** Tabs on a project's page. */
export type DetailTab = "details" | "code" | "readme";

/**
 * Where a link can open a project: a tab, or a section inside one. The sections
 * carry the old tabs' names (GitHub, Dev environment, Changes, History, Logs),
 * so buttons that say "Logs" and older links land on that part of the page.
 * Logs open the logs drawer.
 */
export type DetailTarget = DetailTab | "alerts" | "github" | "dev" | "changes" | "history" | "logs";

export const VIEWS: View[] = ["dashboard", "projects", "containers", "ports", "attention", "ci", "pulls", "activity", "todos", "cleanup", "archived", "status", "hidden", "preferences", "folder", "setup"];
export const DETAIL_TARGETS: DetailTarget[] = ["details", "code", "readme", "alerts", "github", "dev", "changes", "history", "logs"];

/** The tab each target is on. */
export const TAB_OF: Record<DetailTarget, DetailTab> = {
  details: "details",
  code: "code",
  alerts: "details",
  github: "details",
  dev: "details",
  changes: "code",
  history: "code",
  logs: "details",
  readme: "readme",
};

/** Older names a page went by, so search still finds it by them. */
export const VIEW_ALIASES: Partial<Record<View, string[]>> = {
  attention: ["Needs attention"],
  ci: ["CI"],
  activity: ["Commits", "Timeline", "History"],
  cleanup: ["Disk space", "Storage", "Prune", "Utilities"],
  archived: ["Archives", "Archived projects", "Restore"],
  status: ["Health", "Connectivity", "GitHub status", "System status", "Rate limit"],
};

export const VIEW_TITLE: Record<View, string> = {
  dashboard: "Dashboard",
  projects: "Projects",
  containers: "Containers",
  ports: "Ports",
  attention: "Alerts",
  ci: "Checks",
  pulls: "Pull requests",
  activity: "Activity",
  todos: "Todos",
  cleanup: "Cleanup",
  archived: "Archived",
  status: "Status",
  hidden: "Hidden projects",
  preferences: "Preferences",
  folder: "Projects folder",
  setup: "Setup",
};

export interface Item {
  project: ProjectInfo;
  state: StripState;
  status: Status;
}

/** Everything a page can do; Dashboard owns the state behind it. */
export interface Actions {
  open: (name: string) => void;
  /** Open a project at one of its tabs. */
  openTab: (name: string, tab: DetailTarget) => void;
  go: (view: View) => void;
  /** Open the Checks page at a project's rows. */
  showCi: (name: string) => void;
  pull: (name: string) => Promise<void>;
  /** Put a project the server just rescanned (after a git action) in place of the old one. */
  replaceProject: (project: ProjectInfo) => void;
  /** git fetch, so ahead/behind is fresh. */
  fetch: (name: string) => void;
  park: (name: string, fingerprint: string | null) => void;
  setHidden: (names: string[], hidden: boolean) => void;
  toggleTodo: (name: string, todoId: string) => void;
  /** Replace a project's todos (add, edit, remove, reorder), saved at once. */
  setTodos: (name: string, todos: TodoItem[]) => void;
  rescan: () => void;
  /** Something started or stopped; re-check what's running. */
  activity: () => void;
  /** Launch Docker Desktop and wait for the daemon. */
  startDocker: () => void;
}

/** Data every page reads. */
export interface Ctx {
  items: Item[];
  overview: Overview | null;
  /** Host ports published by running containers, per repo. */
  ports: Record<string, number[]>;
  /** "pull" | "fetch" | "park" while that action is in flight, per repo. */
  pending: Record<string, string>;
  errors: Record<string, string>;
  scannedAt: string | null;
  scanning: boolean;
  /** The Docker daemon, from the running poll (null until the first poll). */
  docker: DockerDaemon | null;
  dockerStarting: boolean;
  actions: Actions;
}

export type Counts = Record<"projects" | "servers" | "attention" | "todos" | "hidden" | "changes", number>;
