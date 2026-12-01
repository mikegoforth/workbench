"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  ArrowDown,
  CirclePause,
  CirclePlay,
  CodeXml,
  EllipsisVertical,
  ExternalLink,
  Eye,
  EyeOff,
  LoaderCircle,
  Plus,
  RefreshCw,
  SquareTerminal,
  X,
} from "lucide-react";
import type { StripState } from "@/lib/attention";
import { openInEditor, openInTerminal } from "@/lib/openInEditor";
import { repoHostLabel } from "@/lib/repoUrl";
import { projectStatus } from "@/lib/status";
import type { ProjectInfo, TodoItem } from "@/lib/types";
import { useShortcut } from "@/lib/useShortcut";
import AttentionPanel from "./AttentionPanel";
import ChangedFiles from "./ChangedFiles";
import ContainerLogs from "./ContainerLogs";
import { LifecycleButton, RunPanel, useDevStatus } from "./DevEnvironment";
import { serviceState } from "./Docker";
import GitHubPanel from "./GitHubPanel";
import HistoryPanel from "./HistoryPanel";
import LogsDrawer, { drawerLeftOpen } from "./LogsDrawer";
import ResumeSummary from "./ResumeSummary";
import { Badge, Button, Menu, PageBody, Panel, StatusIcon, TabPanel, Tabs, TabStrip, TitleBar, type MenuItem, type TabItem } from "./ui";
import { askToArchive } from "./ArchiveProject";
import { TAB_OF, type DetailTab, type DetailTarget } from "./model";
import ReadmePanel from "./ReadmePanel";
import { useAppLabels } from "./usePreferences";
import { useRemoteSync } from "./useRemoteSync";

async function saveNotes(projectName: string, notes: string, todos: TodoItem[]) {
  const res = await fetch("/api/notes", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectName, notes, todos }),
  });
  if (!res.ok) throw new Error("Couldn't save notes");
}

/** The card a section link scrolls to: its heading's id. */
const SECTION_HEADING: Partial<Record<DetailTarget, string>> = {
  alerts: "attention-heading",
  github: "github-heading",
  dev: "run-heading",
  history: "history-heading",
};

/** Scroll the page so a card sits just under the sticky title bar and tabs. */
function scrollToCard(headingId: string) {
  const card = document.getElementById(headingId)?.closest("section");
  const main = card?.closest("main");
  if (!card || !main) return;
  const sticky = main.querySelector<HTMLElement>(".sticky")?.offsetHeight ?? 0;
  main.scrollTo({ top: card.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop - sticky - 16 });
}

function Banner({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mb-4 rounded border border-bad-line bg-bad-soft px-5 py-3 text-[13.5px] text-bad">
      {children}
    </p>
  );
}

export default function ProjectDetail({
  project,
  state,
  tab,
  onTab,
  onBack,
  backLabel,
  onUpdate,
  onHiddenChange,
  onPark,
  onPull,
  pullPending,
  stripError,
  onActivity,
  dockerStarting,
  onStartDocker,
}: {
  project: ProjectInfo;
  state: StripState;
  /** The tab to show, or a section on one (Logs, History, README…) to scroll to. */
  tab: DetailTarget;
  onTab: (tab: DetailTarget) => void;
  onBack: () => void;
  /** The page Back returns to. */
  backLabel: string;
  onUpdate: (p: ProjectInfo) => void;
  onHiddenChange: (hidden: boolean) => void;
  onPark: (fingerprint: string | null) => void;
  onPull: () => void;
  pullPending: boolean;
  stripError?: string | null;
  /** Something started or stopped, so what's running should refresh. */
  onActivity: () => void;
  dockerStarting: boolean;
  onStartDocker: () => void;
}) {
  const [notes, setNotes] = useState(project.notes || "");
  const [todos, setTodos] = useState<TodoItem[]>(project.todos || []);
  const [newTodo, setNewTodo] = useState("");
  // Notes save on blur, todos as you change them: "Saving…", then a brief "Saved",
  // on the card that saved (they're stored together, but shown apart).
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [saveSource, setSaveSource] = useState<"notes" | "todos">("notes");
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(savedTimer.current), []);
  const [notesFocused, setNotesFocused] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [opening, setOpening] = useState<"editor" | "terminal" | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const dev = useDevStatus(project.name, onActivity);
  const apps = useAppLabels();
  const sync = useRemoteSync(project, onUpdate);

  const openWith = async (app: "editor" | "terminal") => {
    setOpening(app);
    setOpenError(null);
    try {
      await (app === "editor" ? openInEditor(project.name, undefined, apps.editor) : openInTerminal(project.name, apps.terminal));
    } catch (e) {
      setOpenError((e as Error).message);
    } finally {
      setOpening(null);
    }
  };

  useShortcut(["o"], () => openWith("editor"));
  useShortcut(["t"], () => openWith("terminal"));
  useShortcut(["g"], () => window.open(project.repoUrl, "_blank", "noopener,noreferrer"), { enabled: !!project.repoUrl });
  useShortcut(["s"], () => dev.act("start"), { enabled: dev.canStart });

  const isGit = project.isGitRepo;
  const status = projectStatus(state);
  const onGitHub = !!project.repoUrl && repoHostLabel(project.repoUrl) === "GitHub";
  const behind = project.aheadBehind?.behind ?? 0;
  const ahead = project.aheadBehind?.ahead ?? 0;
  const changed = (project.uncommittedChanges ?? 0) + (project.untrackedFiles ?? 0);
  const pendingTodos = todos.filter((t) => !t.done).length;
  const historyKey = `${project.branch}|${project.lastCommitDate}|${ahead}|${behind}|${project.lastFetchedAt}`;
  const notesOpen = notesFocused || notes.length > 0;

  const persist = async (nextNotes: string, nextTodos: TodoItem[], source: "notes" | "todos") => {
    clearTimeout(savedTimer.current);
    setSaveSource(source);
    setSaveState("saving");
    setNotesError(null);
    try {
      await saveNotes(project.name, nextNotes, nextTodos);
      onUpdate({ ...project, notes: nextNotes, todos: nextTodos });
      setSaveState("saved");
      savedTimer.current = setTimeout(() => setSaveState("idle"), 2000);
    } catch (e) {
      setNotesError((e as Error).message);
      setSaveState("idle");
    }
  };

  const updateTodos = (updated: TodoItem[]) => {
    setTodos(updated);
    persist(notes, updated, "todos");
  };

  const addTodo = () => {
    if (!newTodo.trim()) return;
    updateTodos([...todos, { id: crypto.randomUUID(), text: newTodo.trim(), done: false, createdAt: new Date().toISOString() }]);
    setNewTodo("");
  };

  // ---- Title bar ----

  // The repo's link is under the title, so it isn't in here too.
  const more: MenuItem[] = [];
  if (state.fingerprint) {
    more.push(
      state.parked
        ? { label: "Unpark", icon: CirclePlay, onSelect: () => onPark(null) }
        : { label: "Park until it changes", icon: CirclePause, onSelect: () => onPark(state.fingerprint) }
    );
  }
  more.push(
    project.hidden
      ? { label: "Unhide", icon: Eye, onSelect: () => onHiddenChange(false) }
      : { label: "Hide from lists", icon: EyeOff, onSelect: () => onHiddenChange(true) }
  );
  more.push({ label: "Archive…", icon: Archive, onSelect: () => askToArchive(project.name, { leave: true }) });

  // The title bar owns the lifecycle: Start is the page's one filled button.
  const actions = (
    <>
      <span className="mr-2 ml-2 inline-flex">
        <LifecycleButton dev={dev} />
      </span>
      <Button variant="ghost" icon={opening === "editor" ? LoaderCircle : CodeXml} spin={opening === "editor"} onClick={() => openWith("editor")} disabled={opening !== null} title={`Open in ${apps.editor} (O)`}>
        Open in {apps.editor}
      </Button>
      <Button variant="ghost" icon={SquareTerminal} onClick={() => openWith("terminal")} disabled={opening !== null} title={apps.terminal === "Terminal" ? "Open a terminal window here (T)" : `Open ${apps.terminal} here (T)`}>
        {apps.terminal}
      </Button>
      {sync.enabled && (
        <Button variant="ghost" icon={RefreshCw} spin={sync.fetching} onClick={sync.fetchRemote} disabled={sync.fetching || pullPending} title="git fetch --all --prune">
          Fetch
        </Button>
      )}
      {/* Pull only fast-forwards: a branch with commits of its own to push needs Rebase (in Alerts) instead. */}
      {sync.enabled && behind > 0 && ahead === 0 && (
        <Button variant="ghost" icon={pullPending ? LoaderCircle : ArrowDown} spin={pullPending} onClick={onPull} disabled={sync.fetching || pullPending} title="git pull --ff-only: only fast-forwards, never merges">
          Pull {behind}
        </Button>
      )}
      <Menu label="More actions" icon={EllipsisVertical} size="md" items={more} />
    </>
  );

  // The project (Details: GitHub, where you left off, notes, what runs), the
  // code (changes, then history; git projects only), and the README. Container
  // logs are in a drawer along the bottom, on every tab.
  const tabs: TabItem<DetailTab>[] = [
    { id: "details", label: "Details" },
    ...(isGit ? [{ id: "code" as const, label: "Code", count: changed || undefined }] : []),
    { id: "readme", label: "README" },
  ];
  const wanted = TAB_OF[tab];
  const activeTab = tabs.some((t) => t.id === wanted) ? wanted : "details";
  // Until the status arrives, trust a link straight to the logs.
  const containers = (dev.status?.stacks ?? []).flatMap((st) => st.services.filter((sv) => sv.container));
  const hasContainers = dev.status ? containers.length > 0 : tab === "logs";
  const upCount = containers.filter((sv) => serviceState(sv).up).length;
  // The logs drawer: open when a link asks for the logs, or when you left it open.
  const [logsOpen, setLogsOpen] = useState(() => tab === "logs" || drawerLeftOpen());
  const [seenTab, setSeenTab] = useState(tab);
  if (tab !== seenTab) {
    setSeenTab(tab);
    if (tab === "logs") setLogsOpen(true);
  }

  // A link to a section opens its tab scrolled to it. The cards above it (stacks,
  // scripts) and the section itself load on their own and change size, so it's
  // kept in place as they do: until you scroll yourself, for 3 seconds at most.
  const section = activeTab === wanted ? SECTION_HEADING[tab] : undefined;
  useEffect(() => {
    if (!section) return;
    const main = document.querySelector("main");
    const panel = main?.querySelector('[role="tabpanel"]');
    let held = true;
    const pin = () => held && scrollToCard(section);
    const frame = requestAnimationFrame(pin);
    const resize = new ResizeObserver(pin);
    if (panel) resize.observe(panel);
    const release = () => {
      held = false;
      resize.disconnect();
    };
    const timer = setTimeout(release, 3000);
    const events = ["wheel", "touchmove", "keydown", "mousedown"] as const;
    for (const e of events) main?.addEventListener(e, release, { passive: true });
    return () => {
      release();
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      for (const e of events) main?.removeEventListener(e, release);
    };
  }, [section]);

  const saved = (source: "notes" | "todos") => (
    <span aria-live="polite" className="text-[12.5px] text-fg-3">
      {saveSource === source && (saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : "")}
    </span>
  );
  const saveError = (source: "notes" | "todos") =>
    notesError && saveSource === source ? (
      <p role="alert" className="mt-2 text-[12.5px] font-medium text-bad">
        {notesError}
      </p>
    ) : null;

  const notesCard = (
    <Panel id="notes-heading" title="Notes" actions={saved("notes")} bodyClassName="p-4">
      <textarea
        id="project-notes"
        aria-labelledby="notes-heading"
        value={notes}
        // One line until it's in use, so an empty note doesn't take the page's best spot.
        rows={notesOpen ? 6 : 1}
        onChange={(e) => setNotes(e.target.value)}
        onFocus={() => setNotesFocused(true)}
        onBlur={(e) => {
          setNotesFocused(false);
          if (e.target.value !== (project.notes || "")) persist(e.target.value, todos, "notes");
        }}
        className={`block w-full rounded border border-line bg-surface px-3 text-[13.5px] leading-relaxed text-fg focus:border-brand focus:ring-1 focus:ring-brand focus:outline-none ${
          notesOpen ? "resize-y py-2" : "h-8 resize-none overflow-hidden py-1"
        }`}
        placeholder={notesOpen ? "Where did you leave off? What's next?" : "Add a note…"}
      />
      {saveError("notes")}
    </Panel>
  );

  const todosCard = (
    <Panel
      id="todos-heading"
      title="Todos"
      description={todos.length > 0 ? `${pendingTodos} of ${todos.length} open` : undefined}
      actions={saved("todos")}
      bodyClassName="flex flex-col p-4"
    >
      {todos.length > 0 ? (
        <ul className="-mx-1 mb-3 max-h-96 overflow-y-auto">
          {todos.map((todo) => (
            <li key={todo.id} className="group flex items-center gap-2.5 rounded px-1 py-1 hover:bg-hover">
              <input
                type="checkbox"
                checked={todo.done}
                onChange={() => updateTodos(todos.map((t) => (t.id === todo.id ? { ...t, done: !t.done } : t)))}
                aria-label={`Mark "${todo.text}" ${todo.done ? "open" : "done"}`}
                className="size-4 shrink-0 accent-brand"
              />
              <span className={`min-w-0 flex-1 text-[13.5px] ${todo.done ? "text-fg-3 line-through" : "text-fg"}`}>{todo.text}</span>
              <Button
                size="sm"
                variant="plain"
                icon={X}
                onClick={() => updateTodos(todos.filter((t) => t.id !== todo.id))}
                aria-label={`Remove "${todo.text}"`}
                className="opacity-100 focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-3 text-[13px] text-fg-3">No todos yet.</p>
      )}
      <div className="flex gap-2">
        <input
          type="text"
          value={newTodo}
          onChange={(e) => setNewTodo(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addTodo()}
          aria-label="New todo"
          placeholder="Add a todo"
          className="h-8 min-w-0 flex-1 rounded border border-line bg-surface px-3 text-[13.5px] text-fg focus:border-brand focus:ring-1 focus:ring-brand focus:outline-none"
        />
        <Button icon={Plus} onClick={addTodo} disabled={!newTodo.trim()}>
          Add
        </Button>
      </div>
      {saveError("todos")}
    </Panel>
  );

  // Is it running, and where: the project's status, then the dev server's URL.
  const titleStatus = (
    <span className="ml-1 inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <StatusIcon status={status} label />
      {state.parked && status.label !== "Parked" && <Badge>Parked</Badge>}
      {project.hidden && <Badge icon={EyeOff}>Hidden</Badge>}
      {dev.status?.url && (
        <a
          href={dev.status.url}
          target="_blank"
          rel="noopener noreferrer"
          title="Open the dev server"
          className="inline-flex items-center gap-1 font-mono text-[12.5px] text-brand-text hover:underline"
        >
          {dev.status.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}
          <ExternalLink aria-hidden size={12} />
        </a>
      )}
    </span>
  );

  // Where it lives, under the name on every tab: the folder, and the repo on the web (or that it isn't one).
  const where = (
    <>
      <span className="font-mono break-all" title="Project folder">
        {project.path}
      </span>
      {project.repoUrl ? (
        <a
          href={project.repoUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={`Open on ${repoHostLabel(project.repoUrl)} (G)`}
          className="inline-flex items-center gap-1 text-brand-text hover:underline"
        >
          {project.repoUrl.replace(/^https?:\/\/[^/]+\//, "")} on {repoHostLabel(project.repoUrl)}
          <ExternalLink aria-hidden size={12} />
        </a>
      ) : (
        !isGit && <span>Not a git repository</span>
      )}
    </>
  );

  const body = (
    <>
      {activeTab === "details" && (
        <div className="space-y-6">
          {/* Grouped by purpose. Left, the project: where it stands, what needs fixing, what runs (setup problems sit
              right above the Start they affect). Right, yours: notes and todos, in a column like the Dashboard's
              calendar on wide screens; below the rest on narrower ones. */}
          <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
            <div className="flex min-w-0 flex-1 flex-col gap-6">
              {onGitHub && <GitHubPanel projectName={project.name} />}
              {/* Git only: the folder, and that it isn't a repo, are under the title. */}
              {isGit && (
                <ResumeSummary
                  project={project}
                  historyKey={historyKey}
                  fetching={sync.fetching}
                  onFetch={sync.enabled && !pullPending ? sync.fetchRemote : undefined}
                  onChanges={() => onTab("changes")}
                  onHistory={() => onTab("history")}
                />
              )}
              {/* Only when something needs fixing; the summary covers uncommitted work. */}
              <AttentionPanel
                project={project}
                state={state}
                dev={dev}
                pullPending={pullPending}
                onPull={onPull}
                onLogs={() => onTab("logs")}
                onChanges={isGit ? () => onTab("changes") : undefined}
                onUpdate={onUpdate}
              />
              <RunPanel dev={dev} dockerStarting={dockerStarting} onStartDocker={onStartDocker} />
            </div>
            <div className="flex min-w-0 flex-col gap-6 xl:w-80 xl:shrink-0">
              {notesCard}
              {todosCard}
            </div>
          </div>
        </div>
      )}

      {activeTab === "readme" && <ReadmePanel projectName={project.name} repoUrl={project.repoUrl} />}

      {activeTab === "code" && (
        <div className="space-y-6">
          <ChangedFiles projectName={project.name} files={project.files ?? []} truncated={project.filesTruncated} limit={100} />
          <HistoryPanel projectName={project.name} repoUrl={project.repoUrl} refreshKey={historyKey} />
        </div>
      )}

    </>
  );

  return (
    // A column the height of the window at least, so the logs drawer sits at the bottom even on a short page.
    <Tabs label="Project sections" tabs={tabs} value={activeTab} onChange={onTab} shortcuts className="flex min-h-full flex-col">
      <div className="sticky top-0 z-20">
        <TitleBar title={project.name} onBack={onBack} backLabel={`Back to ${backLabel}`} status={titleStatus} subtitle={where} actions={actions} />
        {/* One tab (a folder that isn't a git repo) needs no strip. */}
        {tabs.length > 1 && <TabStrip />}
      </div>
      <PageBody className="flex-1">
        {(openError || stripError || sync.error) && <Banner>{openError ?? stripError ?? sync.error}</Banner>}

        {/* Without a strip (one tab) there's no tab panel either: React Aria needs the strip's tab ids. */}
        {tabs.length > 1 ? <TabPanel id={activeTab}>{body}</TabPanel> : body}

        {/* Keyboard hints: only where there's a keyboard to use them. */}
        <p className="mt-6 hidden text-[12px] text-fg-3 sm:block">
          Keys: <span className="font-mono">[</span>/<span className="font-mono">]</span> previous / next tab · <span className="font-mono">O</span> {apps.editor} · <span className="font-mono">T</span> {apps.terminal} · <span className="font-mono">S</span> Start
          {project.repoUrl && (
            <>
              {" "}
              · <span className="font-mono">G</span> {repoHostLabel(project.repoUrl)}
            </>
          )}{" "}
          · <span className="font-mono">J</span>/<span className="font-mono">K</span> next / previous project · <span className="font-mono">Esc</span> back
        </p>
      </PageBody>
      {hasContainers && (
        <LogsDrawer
          title="Container logs"
          summary={dev.status ? `${containers.length} container${containers.length === 1 ? "" : "s"}, ${upCount} running` : undefined}
          open={logsOpen}
          onOpenChange={setLogsOpen}
        >
          <ContainerLogs projectName={project.name} />
        </LogsDrawer>
      )}
    </Tabs>
  );
}
