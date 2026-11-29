"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { FolderPlus, LoaderCircle, RefreshCw, X } from "lucide-react";
import { staleParks, stripState } from "@/lib/attention";
import { listCount } from "@/lib/pullRequestRows";
import { rescanMs } from "@/lib/preferences";
import { changedCount, openTodoCount, projectStatus } from "@/lib/status";
import type { ContainerProblem, DockerDaemon, Overview, ProjectInfo, ProjectsDirInfo, RecentProject, RequirementsResult, TodoItem } from "@/lib/types";
import { useShortcut } from "@/lib/useShortcut";
import ActivityView from "./ActivityView";
import ContainersView from "./ContainersView";
import AppBar from "./AppBar";
import AttentionView from "./AttentionView";
import AlertsBell from "./AlertsBell";
import DashboardView from "./DashboardView";
import { DockerNotice } from "./Docker";
import type { DesktopCommand } from "../../electron/updateTypes";
import { Button, PageBody, TitleBar } from "./ui";
import { DETAIL_TARGETS, VIEW_TITLE, VIEWS, type Actions, type Counts, type Ctx, type DetailTarget, type Item, type View } from "./model";
import ProjectDetail from "./ProjectDetail";
import ProjectPicker from "./ProjectPicker";
import Preferences from "./Preferences";
import ProjectsFolder from "./ProjectsFolder";
import CiView, { ciErrorOf, isFailing, loadCi, shownTargets, type CiState } from "./CiView";
import PullRequestsView, { loadErrorOf, loadPullRequests, type PullRequestsState } from "./PullRequestsView";
import Setup from "./Setup";
import { queryRows, type ChipId, type Sort, type SortKey } from "./projectQuery";
import ProjectsView from "./ProjectsView";
import PortsView from "./PortsView";
import SideNav from "./SideNav";
import StatusBar from "./StatusBar";
import { refreshPage } from "./useRefresh";
import { prefetchCleanupSummary } from "./useCleanupSummary";
import CleanupView from "./CleanupView";
import ArchivedView from "./ArchivedView";
import { ContextMenuHost } from "./contextMenu";
import { ArchiveHost } from "./ArchiveProject";
import TodosView from "./TodosView";
import { usePreferences } from "./usePreferences";

const RUNNING_POLL_MS = 5000;
// The server caches a minute; this keeps the nav's review count current without hammering GitHub.
const PULL_REQUESTS_POLL_MS = 3 * 60_000;
// Same for CI and the nav's failing count; the Checks page itself rechecks every 30s while anything runs.
const CI_POLL_MS = 3 * 60_000;
const DOCKER_WAIT_MS = 120_000;

interface RunningPoll {
  running: string[];
  ports?: Record<string, number[]>;
  problems: Record<string, ContainerProblem[]>;
  docker: DockerDaemon;
}

async function getJSON<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
  return body as T;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** Where you are: a page from the nav, and optionally a project opened from it. */
interface Route {
  view: View;
  project: string | null;
  tab: DetailTarget;
}

const isView = (v: unknown): v is View => typeof v === "string" && VIEWS.includes(v as View);

/**
 * The route from the address bar. A project page has one address,
 * ?p=<name>[&tab=…], whichever page it was opened from; that page (for Back and
 * the sidebar's highlight) rides in the history entry's state instead. Older
 * links with &view= still work.
 */
function readRoute(): Route {
  const q = new URLSearchParams(location.search);
  const view = q.get("view");
  const fromState = (history.state as { view?: unknown } | null)?.view;
  const tab = q.get("tab") as DetailTarget | null;
  return {
    view: isView(view) ? view : q.get("p") && isView(fromState) ? fromState : "dashboard",
    project: q.get("p"),
    tab: tab && DETAIL_TARGETS.includes(tab) ? tab : "details",
  };
}

function routeUrl(r: Route): string {
  const q = new URLSearchParams();
  if (r.project) {
    q.set("p", r.project);
    if (r.tab !== "details") q.set("tab", r.tab);
  } else if (r.view !== "dashboard") q.set("view", r.view);
  const s = q.toString();
  return s ? `?${s}` : location.pathname;
}

export default function Dashboard() {
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [scannedAt, setScannedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [dirInfo, setDirInfo] = useState<ProjectsDirInfo | null>(null);
  // Node, Docker and Git. Missing ones are shown before anything else, unless skipped for this session.
  const [requirements, setRequirements] = useState<RequirementsResult | null>(null);
  const [checkingRequirements, setCheckingRequirements] = useState(false);
  const [requirementsSkipped, setRequirementsSkipped] = useState(false);
  // When first-run setup was finished: undefined while loading, null if it hasn't been.
  const [setupCompletedAt, setSetupCompletedAt] = useState<string | null | undefined>(undefined);
  const [running, setRunning] = useState<Set<string>>(new Set());
  const [ports, setPorts] = useState<Record<string, number[]>>({});
  const [problems, setProblems] = useState<Record<string, ContainerProblem[]>>({});
  const [docker, setDocker] = useState<DockerDaemon | null>(null);
  const [dockerStarting, setDockerStarting] = useState(false);
  const [dockerDismissed, setDockerDismissed] = useState(false);
  /** Desktop app: a folder is being dragged over the window, and what came of the last drop. */
  const [dropping, setDropping] = useState(false);
  const [dropNotice, setDropNotice] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  // Bumped when something starts or stops, to re-check what's running right away.
  const [runningCheck, setRunningCheck] = useState(0);

  const [route, setRoute] = useState<Route>({ view: "dashboard", project: null, tab: "details" });
  // Projects opened here, most recent first (the Dashboard's Recently opened), kept in settings.
  const [recent, setRecent] = useState<RecentProject[]>([]);
  useEffect(() => {
    getJSON<RecentProject[]>("/api/recent")
      .then(setRecent)
      .catch(() => {});
  }, []);
  const [query, setQuery] = useState("");
  const [chips, setChips] = useState<Set<ChipId>>(new Set());
  // The Projects page's Author filter (an authorKey), or anyone.
  const [author, setAuthor] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>({ key: "status", dir: "asc" });
  const [focusName, setFocusName] = useState<string | null>(null);
  const [picker, setPicker] = useState<"search" | null>(null);
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pending, setPending] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [prs, setPrs] = useState<PullRequestsState>({ data: null, error: null, loading: true });
  const [ci, setCi] = useState<CiState>({ data: null, error: null, loading: true });
  /** A project the Checks page should scroll to (from the Dashboard's Checks button); cleared once shown. */
  const [ciFocus, setCiFocus] = useState<string | null>(null);
  // Editor, terminal and rescan interval; loading them here also readies every Open in … label.
  const preferences = usePreferences();

  // First scan and the overview; the URL's route applies once the list is known.
  useEffect(() => {
    let cancelled = false;
    // Show where the URL points while the first scan runs (it's checked once the list is known),
    // and give a project page its one address (an older link had &view= in it).
    const first = readRoute();
    setRoute(first);
    history.replaceState({ view: first.view }, "", routeUrl(first));
    getJSON<ProjectInfo[]>("/api/projects")
      .then((data) => {
        if (cancelled) return;
        setProjects(data);
        setScannedAt(new Date().toISOString());
        setError(null);
        const r = readRoute();
        setRoute(r.project && !data.some((p) => p.name === r.project) ? { ...r, project: null } : r);
        if (r.project) setFocusName(r.project);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    getJSON<Overview>("/api/overview")
      .then((o) => {
        if (!cancelled) setOverview(o);
      })
      .catch(() => {});
    getJSON<{ completedAt: string | null }>("/api/setup")
      .then((s) => {
        if (!cancelled) setSetupCompletedAt(s.completedAt);
      })
      // Can't tell: assume it's done rather than trap anyone in setup.
      .catch(() => {
        if (!cancelled) setSetupCompletedAt(new Date(0).toISOString());
      });
    getJSON<RequirementsResult>("/api/requirements")
      .then((r) => {
        if (!cancelled) setRequirements(r);
      })
      // If the check itself fails, don't lock anyone out of the dashboard.
      .catch(() => {
        if (!cancelled) setRequirements({ ok: true, requirements: [] });
      });
    getJSON<ProjectsDirInfo>("/api/projects-dir")
      .then((d) => {
        if (!cancelled) setDirInfo(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Browser back / forward.
  useEffect(() => {
    const onPop = () => setRoute(readRoute());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // What's running (dev servers, scripts, containers), polled.
  const runningRef = useRef(running);
  useEffect(() => {
    runningRef.current = running;
  });
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (document.hidden) return;
      getJSON<RunningPoll>("/api/dev/running")
        .then((data) => {
          if (cancelled) return;
          const next = new Set(data.running);
          const prev = runningRef.current;
          if (next.size !== prev.size || [...next].some((n) => !prev.has(n))) setRunning(next);
          // Only replace when changed, so a quiet poll doesn't re-render every page.
          const same = <T,>(a: T, b: T) => JSON.stringify(a) === JSON.stringify(b);
          const nextPorts = data.ports ?? {};
          setPorts((p) => (same(p, nextPorts) ? p : nextPorts));
          setProblems((p) => (same(p, data.problems) ? p : data.problems));
          setDocker((d) => (same(d, data.docker) ? d : data.docker));
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, RUNNING_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [runningCheck]);

  // Open PRs involving you, across GitHub: on load, every few minutes while visible, and on refresh.
  const prsRequest = useRef(0);
  const refreshPullRequests = (fresh: boolean) => {
    const id = ++prsRequest.current;
    setPrs((s) => ({ ...s, loading: true }));
    loadPullRequests(fresh)
      .then((data) => {
        if (id === prsRequest.current) setPrs({ data, error: null, loading: false });
      })
      // Keep what's on screen; the page says it couldn't refresh.
      .catch((e) => {
        if (id === prsRequest.current) setPrs((s) => ({ ...s, error: loadErrorOf(e), loading: false }));
      });
  };
  const refreshPullRequestsRef = useRef(refreshPullRequests);
  useEffect(() => {
    refreshPullRequestsRef.current = refreshPullRequests;
  });
  useEffect(() => {
    refreshPullRequestsRef.current(false);
    const timer = setInterval(() => {
      if (!document.hidden) refreshPullRequestsRef.current(false);
    }, PULL_REQUESTS_POLL_MS);
    return () => clearInterval(timer);
  }, []);

  // CI across GitHub repos and your PRs: the same rhythm as pull requests.
  const ciRequest = useRef(0);
  const refreshCi = (fresh: boolean) => {
    const id = ++ciRequest.current;
    setCi((s) => ({ ...s, loading: true }));
    loadCi(fresh)
      .then((data) => {
        if (id === ciRequest.current) setCi({ data, error: null, loading: false });
      })
      // Keep what's on screen; the page says it couldn't refresh.
      .catch((e) => {
        if (id === ciRequest.current) setCi((s) => ({ ...s, error: ciErrorOf(e), loading: false }));
      });
  };
  const refreshCiRef = useRef(refreshCi);
  useEffect(() => {
    refreshCiRef.current = refreshCi;
  });
  useEffect(() => {
    refreshCiRef.current(false);
    const timer = setInterval(() => {
      if (!document.hidden) refreshCiRef.current(false);
    }, CI_POLL_MS);
    return () => clearInterval(timer);
  }, []);

  // ---- Derived ----

  const items = useMemo<Item[]>(
    () =>
      projects.map((project) => {
        const state = stripState(project, overview?.entries[project.name], running.has(project.name), problems[project.name]);
        return { project, state, status: projectStatus(state) };
      }),
    [projects, overview, running, problems]
  );

  // A park lasts until the parked issues change. Once they differ, judged on complete data
  // (GitHub answered and the Docker poll is in), drop it, so the same issues coming back
  // later show again instead of being hidden by the old park.
  const clearingParks = useRef(new Set<string>());
  useEffect(() => {
    if (!overview || overview.githubError || docker === null) return;
    for (const name of staleParks(items)) {
      if (clearingParks.current.has(name)) continue;
      clearingParks.current.add(name);
      fetch("/api/park", jsonInit("PUT", { projectName: name, fingerprint: null }))
        .then((res) => {
          if (res.ok) setProjects((prev) => prev.map((p) => (p.name === name ? { ...p, parkedFingerprint: undefined } : p)));
        })
        .catch(() => {})
        .finally(() => clearingParks.current.delete(name));
    }
  }, [items, overview, docker]);

  const derived = useMemo(() => {
    const visible = items.filter((i) => !i.project.hidden);
    // Running includes hidden projects, so nothing hides a server you forgot.
    const servers = items.filter((i) => i.state.bay === "running").sort((a, b) => a.project.name.localeCompare(b.project.name));
    const attention = visible
      .filter((i) => i.state.reasons.some((r) => r.severity !== "note"))
      .sort((a, b) => a.status.rank - b.status.rank || Date.parse(b.project.lastCommitDate ?? "0") - Date.parse(a.project.lastCommitDate ?? "0"));
    const counts: Counts = {
      projects: visible.length,
      servers: servers.length,
      attention: attention.filter((i) => !i.state.parked).length,
      todos: visible.reduce((n, i) => n + openTodoCount(i.project), 0),
      hidden: items.length - visible.length,
      changes: visible.filter((i) => changedCount(i.project) > 0).length,
    };
    return { visible, servers, attention, counts };
  }, [items]);

  const listHidden = route.view === "hidden";
  const rows = useMemo(() => queryRows(items, listHidden, query, chips, sort, author), [items, listHidden, query, chips, sort, author]);

  // The order j / k walks: whatever list the current page shows.
  const navOrder =
    route.view === "attention"
        ? derived.attention
        : route.view === "projects" || route.view === "hidden"
          ? rows
          : queryRows(items, false, "", new Set(), sort);

  const openItem = route.project ? (items.find((i) => i.project.name === route.project) ?? null) : null;

  // Note each project as it's opened, for the Dashboard's Recently opened.
  const openedName = openItem?.project.name ?? null;
  useEffect(() => {
    if (!openedName) return;
    fetch("/api/recent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ project: openedName }) })
      .then((res) => (res.ok ? (res.json() as Promise<RecentProject[]>) : null))
      .then((list) => list && setRecent(list))
      .catch(() => {});
  }, [openedName]);

  // ---- Navigation ----

  const navigate = (patch: Partial<Route>, { replace = false } = {}) => {
    const next: Route = { ...route, ...patch };
    if (patch.project !== undefined && patch.project !== route.project && patch.tab === undefined) next.tab = "details";
    const url = routeUrl(next);
    // The page it came from rides in the history entry (not the address), for Back and the sidebar.
    if (replace) history.replaceState({ view: next.view }, "", url);
    else history.pushState({ view: next.view }, "", url);
    setRoute(next);
  };

  const go = (view: View) => {
    setDrawerOpen(false);
    navigate({ view, project: null });
  };

  const open = (name: string, opts?: { replace?: boolean }) => {
    setFocusName(name);
    navigate({ project: name }, opts);
  };

  const back = () => {
    if (route.project) navigate({ project: null });
  };

  // ☰ shows on small screens only (the sidebar collapses from its own button): it opens the drawer.
  const toggleNav = () => setDrawerOpen((o) => !o);

  // ⌘K / Ctrl+K, or "/" outside a text field, opens search.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable);
      if (((e.metaKey || e.ctrlKey) && e.key?.toLowerCase() === "k") || (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey)) {
        e.preventDefault();
        setPicker((p) => (p ? null : "search"));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // The desktop app's menus and menu-bar icon open pages (Go menu, Preferences…), search and refresh here.
  const openPage = useEffectEvent((page: string) => {
    if (isView(page)) go(page);
  });
  useEffect(() => window.workbench?.onOpenPage((page) => openPage(page)), []);
  const runCommand = useEffectEvent((command: DesktopCommand) => {
    if (command === "search") setPicker("search");
    else if (command === "rescan") refreshAll();
  });
  useEffect(() => window.workbench?.onCommand?.((command) => runCommand(command)), []);
  // The menu-bar menu opens a running project here.
  const openFromMenu = useEffectEvent((project: string) => open(project));
  useEffect(() => window.workbench?.onOpenProject?.((project) => openFromMenu(project)), []);

  // Desktop app: drop a folder on the window to add it as a projects folder (the same check
  // as Preferences' Add folder), then Preferences shows it in the list.
  const addDroppedFolders = useEffectEvent(async (files: File[]) => {
    const dirs = files.map((f) => window.workbench?.pathForFile?.(f) ?? "").filter(Boolean);
    const added: string[] = [];
    const problems: string[] = [];
    for (const dir of dirs) {
      const res = await fetch("/api/project-folders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dir }) }).catch(() => null);
      const body = await res?.json().catch(() => null);
      if (res?.ok) added.push(dir);
      else problems.push(body?.error ?? `Couldn't add ${dir}`);
    }
    if (added.length > 0) {
      go("preferences");
      rescan();
    }
    const name = (dir: string) => dir.split(/[\\/]/).filter(Boolean).pop() ?? dir;
    setDropNotice(
      problems.length > 0
        ? { tone: "warn", text: problems.join(" ") }
        : added.length > 0
          ? { tone: "ok", text: `Added ${added.map(name).join(", ")} to your project folders. Every folder in ${added.length === 1 ? "it" : "them"} is a project now.` }
          : null
    );
  });
  useEffect(() => {
    if (!window.workbench?.pathForFile) return;
    const carriesFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      depth++;
      setDropping(true);
    };
    const over = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const leave = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDropping(false);
    };
    const drop = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDropping(false);
      void addDroppedFolders([...(e.dataTransfer?.files ?? [])]);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  const listFocus = route.view === "projects" || route.view === "hidden";
  useShortcut(
    ["ArrowDown", "ArrowUp", "j", "k"],
    (e) => {
      if (navOrder.length === 0) return;
      const current = route.project ?? focusName;
      const i = navOrder.findIndex((it) => it.project.name === current);
      const step = e.key === "ArrowDown" || e.key.toLowerCase() === "j" ? 1 : -1;
      const next = navOrder[i === -1 ? 0 : Math.min(navOrder.length - 1, Math.max(0, i + step))];
      if (route.project) open(next.project.name, { replace: true });
      else setFocusName(next.project.name);
    },
    { allowRepeat: true, enabled: !picker && (!!route.project || listFocus) }
  );
  useShortcut(["Enter"], () => focusName && open(focusName), { enabled: !picker && !route.project && listFocus && !!focusName, skipControls: true });
  useShortcut(["Escape"], back, { enabled: !picker && !!route.project });

  // Keep the focused row in view.
  useEffect(() => {
    if (!focusName || route.project) return;
    document.querySelector(`[data-row="${CSS.escape(focusName)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [focusName, route.project]);

  // ---- Actions ----

  const mark = (setter: typeof setPending, name: string, value: string | null) =>
    setter((prev) => {
      const next = { ...prev };
      if (value) next[name] = value;
      else delete next[name];
      return next;
    });

  const updateProject = (updated: ProjectInfo) => setProjects((prev) => prev.map((p) => (p.name === updated.name ? updated : p)));

  const pull = async (name: string) => {
    mark(setPending, name, "pull");
    mark(setErrors, name, null);
    try {
      const body = await getJSON<{ project: ProjectInfo }>("/api/git", jsonInit("POST", { projectName: name, action: "pull" }));
      updateProject(body.project);
    } catch (e) {
      mark(setErrors, name, `Pull failed: ${(e as Error).message}`);
    } finally {
      mark(setPending, name, null);
    }
  };

  const fetchRemote = async (name: string) => {
    mark(setPending, name, "fetch");
    mark(setErrors, name, null);
    try {
      const body = await getJSON<{ project: ProjectInfo }>("/api/git", jsonInit("POST", { projectName: name, action: "fetch" }));
      updateProject(body.project);
    } catch (e) {
      mark(setErrors, name, `Fetch failed: ${(e as Error).message}`);
    } finally {
      mark(setPending, name, null);
    }
  };

  const park = async (name: string, fingerprint: string | null) => {
    mark(setPending, name, "park");
    mark(setErrors, name, null);
    try {
      await getJSON("/api/park", jsonInit("PUT", { projectName: name, fingerprint }));
      setProjects((prev) => prev.map((p) => (p.name === name ? { ...p, parkedFingerprint: fingerprint ?? undefined } : p)));
    } catch (e) {
      mark(setErrors, name, `Couldn't park it: ${(e as Error).message}`);
    } finally {
      mark(setPending, name, null);
    }
  };

  const setHidden = async (names: string[], hidden: boolean) => {
    await Promise.all(
      names.map(async (name) => {
        mark(setErrors, name, null);
        try {
          await getJSON("/api/hidden", jsonInit("PUT", { projectName: name, hidden }));
          setProjects((prev) => prev.map((p) => (p.name === name ? { ...p, hidden } : p)));
        } catch (e) {
          mark(setErrors, name, (e as Error).message);
        }
      })
    );
  };

  /** Save a project's todos (added, ticked, edited or removed): shown at once, put back if saving fails. Notes are left alone. */
  const setTodos = async (name: string, todos: TodoItem[]) => {
    const p = projects.find((x) => x.name === name);
    if (!p) return;
    updateProject({ ...p, todos });
    try {
      await getJSON("/api/notes", jsonInit("PUT", { projectName: name, todos }));
    } catch (e) {
      updateProject(p);
      mark(setErrors, name, `Couldn't save the todo: ${(e as Error).message}`);
    }
  };

  const toggleTodo = (name: string, todoId: string) => {
    const p = projects.find((x) => x.name === name);
    if (p) void setTodos(name, (p.todos ?? []).map((t) => (t.id === todoId ? { ...t, done: !t.done } : t)));
  };

  /**
   * Scan the projects folder again. Pressing Rescan also refreshes GitHub and
   * what's running; a scheduled rescan (Preferences) leaves GitHub to its own cache.
   */
  const scan = (scheduled: boolean) => {
    setLoading(true);
    getJSON<ProjectInfo[]>("/api/projects")
      .then((data) => {
        setProjects(data);
        setScannedAt(new Date().toISOString());
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
    getJSON<Overview>(scheduled ? "/api/overview" : "/api/overview?fresh=1")
      .then(setOverview)
      .catch(() => {});
    if (!scheduled) {
      refreshPullRequests(true);
      refreshCi(true);
      setRunningCheck((n) => n + 1);
    }
  };
  const rescan = () => scan(false);
  /** The top bar's refresh (and Cmd+R): every project, then the page on screen. */
  const refreshAll = () => {
    rescan();
    refreshPage();
  };

  // Rescan on the interval chosen in Preferences (manual only by default),
  // while the window is visible and no scan is already running.
  const scanEvery = preferences ? rescanMs(preferences.preferences.rescan) : null;
  const scanRef = useRef(scan);
  const loadingRef = useRef(loading);
  useEffect(() => {
    scanRef.current = scan;
    loadingRef.current = loading;
  });
  useEffect(() => {
    if (!scanEvery) return;
    const timer = setInterval(() => {
      if (!document.hidden && !loadingRef.current) scanRef.current(true);
    }, scanEvery);
    return () => clearInterval(timer);
  }, [scanEvery]);

  // A new projects folder: everything on screen came from the old one, so scan again.
  const recheckRequirements = () => {
    setCheckingRequirements(true);
    getJSON<RequirementsResult>("/api/requirements")
      .then(setRequirements)
      .catch(() => {})
      .finally(() => setCheckingRequirements(false));
  };

  const onFolderSaved = (info: ProjectsDirInfo) => {
    setDirInfo(info);
    rescan();
  };

  // Launch Docker Desktop, then poll until the daemon answers (or give up after two minutes).
  const startDocker = async () => {
    if (dockerStarting) return;
    setDockerStarting(true);
    try {
      await getJSON("/api/docker", jsonInit("POST", { action: "start-daemon" }));
      const until = Date.now() + DOCKER_WAIT_MS;
      while (Date.now() < until) {
        await new Promise((r) => setTimeout(r, 2000));
        const poll = await getJSON<RunningPoll>("/api/dev/running").catch(() => null);
        if (poll?.docker.state === "running") break;
      }
    } catch (e) {
      setDocker((d) => (d ? { ...d, message: (e as Error).message } : d));
    } finally {
      setDockerStarting(false);
      setRunningCheck((n) => n + 1);
    }
  };

  const actions: Actions = {
    open: (name) => open(name),
    openTab: (name, tab) => {
      setFocusName(name);
      navigate({ project: name, tab });
    },
    go,
    showCi: (name) => {
      setCiFocus(name);
      go("ci");
    },
    pull,
    replaceProject: updateProject,
    fetch: fetchRemote,
    park,
    setHidden,
    toggleTodo,
    setTodos,
    rescan,
    activity: () => setRunningCheck((n) => n + 1),
    startDocker,
  };

  const folderLabel = dirInfo?.display ?? "your projects folder";
  const ctx: Ctx = { items, overview, ports, pending, errors, scannedAt, scanning: loading, docker, dockerStarting, actions };
  // Wait for the requirements too, so a missing one never flashes the dashboard first.
  const initialLoad = (loading && projects.length === 0) || !requirements || setupCompletedAt === undefined;
  // Until the first scan finishes, counts would read 0: show them as unknown instead.
  const firstScan = loading && !scannedAt;
  // Cleanup's numbers take a while to measure the first time: start soon after the app opens,
  // on whatever page, so Cleanup (and the Dashboard's tile) open with them ready.
  const scanned = scannedAt !== null;
  useEffect(() => {
    if (!scanned) return;
    const timer = setTimeout(prefetchCleanupSummary, 4000);
    return () => clearTimeout(timer);
  }, [scanned]);
  // The Dock icon and the menu-bar menu show the Alerts count, like the sidebar's badge.
  const alertCount = derived.counts.attention;
  useEffect(() => {
    if (!firstScan && typeof alertCount === "number") window.workbench?.setAlertCount?.(alertCount);
  }, [alertCount, firstScan]);

  const onSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "updated" || key === "changes" ? "desc" : "asc" }));
  const onChip = (id: ChipId) =>
    setChips((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Setup takes the whole window: on first run, when something required has gone
  // missing since, or when opened from the account menu (Setup).
  // Tool checks that aren't passing; the Setup nav item only shows when there are some.
  const setupIssues = requirements?.requirements.filter((r) => !r.ok).length ?? 0;
  const reviewCount = prs.data ? listCount(prs.data.review) : undefined;
  const ciCount = ci.data ? shownTargets(ci.data, new Set(items.filter((i) => i.project.hidden).map((i) => i.project.name))).filter(isFailing).length : undefined;
  const setupDue =
    requirements !== null &&
    setupCompletedAt !== undefined &&
    (setupCompletedAt === null || (!requirements.ok && !requirementsSkipped) || route.view === "setup");
  if (setupDue && requirements) {
    const leaveSetup = () => {
      setRequirementsSkipped(true);
      if (route.view === "setup") go("dashboard");
    };
    // The bar at the bottom stays, so an update (and the release notes) can be seen from here too.
    return (
      <div className="flex h-dvh flex-col bg-bg text-fg">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Setup
            requirements={requirements}
            checking={checkingRequirements}
            onRecheck={recheckRequirements}
            dirInfo={dirInfo}
            onFolderSaved={onFolderSaved}
            projectCount={projects.length}
            scanning={loading}
            alreadySetUp={!!setupCompletedAt}
            onFinish={async () => {
              const body = await getJSON<{ completedAt: string | null }>("/api/setup", jsonInit("PUT", { completed: true }));
              setSetupCompletedAt(body.completedAt);
              leaveSetup();
            }}
            onClose={leaveSetup}
          />
        </div>
        <StatusBar />
      </div>
    );
  }

  let content;
  if (initialLoad) {
    content = (
      <div className="flex h-full items-center justify-center gap-3 text-[14px] text-fg-2">
        <LoaderCircle aria-hidden size={20} className="animate-spin text-brand" />
        Scanning your project folders…
      </div>
    );
  } else if (error && projects.length === 0) {
    // Usually first run: the default ~/Projects doesn't exist. Offer to pick the folder right here.
    content = (
      <PageBody className="max-w-3xl!">
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-bad-line bg-bad-soft px-5 py-3.5">
          <p className="min-w-0 flex-1 text-[14px] text-bad">
            {dirInfo && !dirInfo.exists ? (
              <>
                <span className="font-mono">{dirInfo.display}</span> doesn&apos;t exist. Choose the folder that holds your projects, or let
                Workbench find it.
              </>
            ) : (
              <>
                Couldn&apos;t scan {folderLabel}: {error}
              </>
            )}
          </p>
          <Button icon={RefreshCw} onClick={rescan}>
            Try again
          </Button>
        </div>
        <ProjectsFolder info={dirInfo} onSaved={onFolderSaved} />
      </PageBody>
    );
  } else if (route.view === "preferences" && !route.project) {
    content = (
      <>
        <TitleBar title="Preferences" />
        <PageBody className="max-w-3xl!">
          <Preferences onChangeMainFolder={() => go("folder")} onFoldersChanged={rescan} />
        </PageBody>
      </>
    );
  } else if (route.view === "folder" && !route.project) {
    content = (
      <>
        <TitleBar title="Projects folder" />
        <PageBody className="max-w-3xl!">
          <ProjectsFolder info={dirInfo} onSaved={onFolderSaved} />
        </PageBody>
      </>
    );
  } else if (openItem) {
    const name = openItem.project.name;
    content = (
      <ProjectDetail
        key={name}
        project={openItem.project}
        state={openItem.state}
        tab={route.tab}
        onTab={(tab) => navigate({ tab }, { replace: true })}
        onBack={back}
        backLabel={VIEW_TITLE[route.view]}
        onUpdate={updateProject}
        onHiddenChange={(hidden) => setHidden([name], hidden)}
        onPark={(fingerprint) => park(name, fingerprint)}
        onPull={() => pull(name)}
        pullPending={pending[name] === "pull"}
        stripError={errors[name]}
        onActivity={actions.activity}
        dockerStarting={dockerStarting}
        onStartDocker={startDocker}
      />
    );
  } else {
    switch (route.view) {
      case "dashboard":
        content = <DashboardView ctx={ctx} visible={derived.visible} attention={derived.attention} servers={derived.servers} recent={recent} prs={prs} />;
        break;
      case "projects":
      case "hidden":
        content = (
          <ProjectsView
            key={route.view}
            ctx={ctx}
            hidden={listHidden}
            rows={rows}
            query={query}
            onQuery={setQuery}
            chips={chips}
            onChip={onChip}
            author={author}
            onAuthor={setAuthor}
            sort={sort}
            onSort={onSort}
            focusName={focusName}
          />
        );
        break;
      case "ports":
        content = <PortsView ctx={ctx} />;
        break;
      case "containers":
        content = <ContainersView ctx={ctx} />;
        break;
      case "attention":
        content = <AttentionView ctx={ctx} items={derived.attention} />;
        break;
      case "pulls":
        content = <PullRequestsView ctx={ctx} prs={prs} onRefresh={() => refreshPullRequests(true)} />;
        break;
      case "ci":
        content = <CiView ctx={ctx} ci={ci} focus={ciFocus} onFocusShown={() => setCiFocus(null)} onRefresh={refreshCi} />;
        break;
      case "activity":
        content = <ActivityView ctx={ctx} />;
        break;
      case "todos":
        content = <TodosView ctx={ctx} items={derived.visible} />;
        break;
      case "cleanup":
        content = <CleanupView ctx={ctx} recent={recent} />;
        break;
      case "archived":
        content = <ArchivedView ctx={ctx} />;
        break;
    }
  }

  return (
    <div className="flex h-dvh flex-col bg-bg text-fg">
      <AppBar
        onToggleNav={toggleNav}
        onHome={() => go("dashboard")}
        currentProject={route.project}
        onSearch={() => setPicker("search")}
        scannedAt={scannedAt}
        scanning={loading}
        onRescan={refreshAll}
        view={route.view}
        hiddenCount={firstScan ? undefined : derived.counts.hidden}
        setupIssues={setupIssues}
        onGo={go}
        alerts={
          <AlertsBell
            ctx={ctx}
            items={derived.attention.filter((i) => !i.state.parked)}
            count={firstScan ? undefined : derived.counts.attention}
            active={route.view === "attention" && !route.project}
          />
        }
      />
      <div className="flex min-h-0 flex-1">
        <SideNav
          className="hidden lg:flex"
          view={route.view}
          counts={derived.counts}
          counting={firstScan}
          reviewCount={reviewCount}
          ciCount={ciCount}
          collapsed={navCollapsed}
          onGo={go}
          onToggleCollapsed={() => setNavCollapsed((c) => !c)}
        />
        {drawerOpen && (
          <div className="fixed inset-x-0 top-(--appbar-h) bottom-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} aria-hidden />
            <SideNav className="relative h-full shadow-pop" view={route.view} counts={derived.counts} counting={firstScan} reviewCount={reviewCount} ciCount={ciCount} collapsed={false} onGo={go} />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {dropNotice && (
            <div
              role="status"
              className={`flex items-center gap-3 border-b px-5 py-2.5 text-[13.5px] ${dropNotice.tone === "ok" ? "border-ok-line bg-ok-soft" : "border-warn-line bg-warn-soft"}`}
            >
              <FolderPlus aria-hidden size={16} className={`shrink-0 ${dropNotice.tone === "ok" ? "text-ok" : "text-warn"}`} />
              <p className="min-w-0 flex-1 text-fg">{dropNotice.text}</p>
              <Button variant="plain" size="sm" icon={X} onClick={() => setDropNotice(null)} aria-label="Dismiss" title="Dismiss" />
            </div>
          )}
          {/* The Containers page says it in place of its table. */}
          {docker && (docker.state === "stopped" || docker.state === "error") && !dockerDismissed && !(route.view === "containers" && !route.project) && (
            <DockerNotice docker={docker} starting={dockerStarting} onStart={startDocker} onDismiss={() => setDockerDismissed(true)} />
          )}
          <main key={route.project ?? route.view} className={`min-h-0 flex-1 overflow-y-auto ${!route.project && (route.view === "dashboard" || route.view === "ports" || route.view === "archived" || route.view === "cleanup" || route.view === "activity" || route.view === "attention") ? "dash-texture" : ""}`}>
            {content}
          </main>
        </div>
      </div>
      {dropping && (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-6">
          <div className="flex items-center gap-3 rounded-xl border-2 border-dashed border-brand bg-surface px-6 py-5 text-[15px] text-fg shadow-pop">
            <FolderPlus aria-hidden size={22} className="text-brand-text" />
            Drop a folder to add it to your project folders
          </div>
        </div>
      )}
      <StatusBar />
      <ContextMenuHost />
      <ArchiveHost ctx={ctx} />
      {picker && (
        <ProjectPicker
          title="Go to"
          items={items}
          currentProject={route.project}
          onOpenProject={(name) => open(name)}
          onGo={go}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}
