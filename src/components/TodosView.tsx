"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronRight, ListTodo, Pencil, Plus, Trash2, X } from "lucide-react";
import { ComboBox, Input, ListBox, SearchField } from "@heroui/react";
import { ageShort } from "@/lib/format";
import { useShortcut } from "@/lib/useShortcut";
import type { TodoItem } from "@/lib/types";
import { Button, Card, EmptyState, PageBody, TextButton } from "./ui";
import type { Ctx, Item } from "./model";
import { defaultProject, makeTodo, restoreTodos, todoGroups, type TodoGroup } from "./todoGroups";

/** The project the composer last added to, per browser. */
const REMEMBER = "workbench.todos.project";
/** How long a ticked todo stays in place, checked, before it folds into Done. */
const SETTLE_MS = 700;
const UNDO_MS = 6000;
/** Search shows once the list is long enough to need it. */
const SEARCH_FROM = 6;
const MAX_CHARS = 2000;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function remembered(): string | null {
  try {
    return localStorage.getItem(REMEMBER);
  } catch {
    return null;
  }
}

function remember(project: string) {
  try {
    localStorage.setItem(REMEMBER, project);
  } catch {
    // Private window or blocked storage: the composer just won't remember.
  }
}

/** A round tick, like a reminders app's: empty ring when open, filled with a check when done. */
function RoundCheck({ checked, label, onChange }: { checked: boolean; label: string; onChange: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`mt-px grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
        checked ? "border-brand bg-brand text-on-brand" : "border-line-strong text-transparent hover:border-brand hover:text-brand"
      }`}
    >
      <Check aria-hidden size={11} strokeWidth={3} />
    </button>
  );
}

/** One todo: tick, text (double-click or the pencil to edit), its age, and edit/delete on hover or focus. */
function TodoRow({
  todo,
  onToggle,
  onEdit,
  onDelete,
}: {
  todo: TodoItem;
  onToggle: () => void;
  onEdit: (text: string) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(todo.text);
  const edit = () => {
    setDraft(todo.text);
    setEditing(true);
  };
  const save = () => {
    setEditing(false);
    const text = draft.trim();
    if (text && text !== todo.text) onEdit(text);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") save();
    if (e.key === "Escape") {
      // Esc cancels the edit here; it doesn't also go back a page.
      e.preventDefault();
      e.stopPropagation();
      setEditing(false);
    }
  };

  return (
    <li className="group flex items-start gap-3 px-4 py-2.5">
      <RoundCheck checked={todo.done} label={`Mark "${todo.text}" ${todo.done ? "open" : "done"}`} onChange={onToggle} />
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={onKey}
          maxLength={MAX_CHARS}
          aria-label="Edit todo"
          className="-my-1 min-w-0 flex-1 rounded-md border border-brand bg-surface px-2 py-1 text-[13.5px] leading-5 text-fg outline-none"
        />
      ) : (
        <span
          onDoubleClick={todo.done ? undefined : edit}
          className={`min-w-0 flex-1 text-[13.5px] leading-5 wrap-break-word transition-colors ${todo.done ? "text-fg-3 line-through" : "text-fg"}`}
        >
          {todo.text}
        </span>
      )}
      {!editing && (
        <>
          {/* Edit and delete show on hover or keyboard focus (always on touch screens), so the list stays quiet. */}
          <span className="-my-1 flex shrink-0 items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
            {!todo.done && <Button variant="ghost" size="sm" icon={Pencil} title={`Edit "${todo.text}"`} onClick={edit} />}
            <Button variant="ghost" size="sm" icon={Trash2} title={`Delete "${todo.text}"`} onClick={onDelete} />
          </span>
          <span className="w-8 shrink-0 text-right text-[12px] leading-5 text-fg-3 tabular-nums" title={`Added ${new Date(todo.createdAt).toLocaleString()}`}>
            {ageShort(todo.createdAt)}
          </span>
        </>
      )}
    </li>
  );
}

/** "Add a todo" at the foot of a project's card: a quiet line that turns into a field, and stays one for the next. */
function InlineAdd({ project, onAdd }: { project: string; onAdd: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const line = "border-t border-line first:border-t-0";
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`flex w-full items-center gap-3 px-4 py-2 text-left text-[13px] text-fg-3 transition-colors hover:bg-hover hover:text-fg-2 ${line}`}
      >
        <Plus aria-hidden size={18} strokeWidth={1.75} className="shrink-0" />
        Add a todo
      </button>
    );
  }
  return (
    <div className={`flex items-center gap-3 px-4 py-1.5 ${line}`}>
      <Plus aria-hidden size={18} strokeWidth={1.75} className="shrink-0 text-brand" />
      <input
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => !text.trim() && setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && text.trim()) {
            onAdd(text);
            setText("");
          }
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setText("");
            setOpen(false);
          }
        }}
        maxLength={MAX_CHARS}
        placeholder={`Add to ${project}`}
        aria-label={`New todo for ${project}`}
        className="min-w-0 flex-1 bg-transparent py-1 text-[13.5px] text-fg outline-none placeholder:text-fg-3"
      />
    </div>
  );
}

/** A project's todos: its name over a card of open todos, a line to add one, and the done ones folded away. */
function ProjectTodos({
  group,
  error,
  onOpenProject,
  onToggle,
  onEdit,
  onDelete,
  onAdd,
  onClearDone,
}: {
  group: TodoGroup;
  error?: string;
  onOpenProject: () => void;
  onToggle: (t: TodoItem) => void;
  onEdit: (t: TodoItem, text: string) => void;
  onDelete: (t: TodoItem) => void;
  onAdd: (text: string) => void;
  onClearDone: () => void;
}) {
  const [showDone, setShowDone] = useState(false);
  const id = `todos-${group.project}`;
  const openCount = group.open.filter((t) => !t.done).length;
  const row = (t: TodoItem) => <TodoRow key={t.id} todo={t} onToggle={() => onToggle(t)} onEdit={(text) => onEdit(t, text)} onDelete={() => onDelete(t)} />;

  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-2 flex items-baseline gap-2 px-1">
        <TextButton onClick={onOpenProject} title={`Open ${group.project}`} className="text-[13.5px] font-semibold">
          {group.project}
        </TextButton>
        <span className="text-[12.5px] text-fg-3 tabular-nums">{openCount > 0 ? `${openCount} open` : "All done"}</span>
      </h2>
      {error && (
        <p role="alert" className="mb-2 rounded-md border border-bad-line bg-bad-soft px-4 py-2 text-[12.5px] text-bad">
          {error}
        </p>
      )}
      <Card className="overflow-hidden">
        {group.open.length > 0 && (
          <ul aria-label={`Open todos in ${group.project}`} className="divide-y divide-line">
            {group.open.map(row)}
          </ul>
        )}
        <InlineAdd project={group.project} onAdd={onAdd} />
        {group.done.length > 0 && (
          <>
            <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2">
              <button
                type="button"
                onClick={() => setShowDone((v) => !v)}
                aria-expanded={showDone}
                className="inline-flex items-center gap-1.5 text-[12.5px] text-fg-2 transition-colors hover:text-fg"
              >
                <ChevronRight aria-hidden size={14} className={`transition-transform ${showDone ? "rotate-90" : ""}`} />
                {group.done.length} done
              </button>
              {showDone && (
                <TextButton onClick={onClearDone} className="text-[12.5px]">
                  Clear done
                </TextButton>
              )}
            </div>
            {showDone && (
              <ul aria-label={`Done in ${group.project}`} className="divide-y divide-line border-t border-line">
                {group.done.map(row)}
              </ul>
            )}
          </>
        )}
      </Card>
    </section>
  );
}

/** The composer's project: type to narrow the list, pick one. */
function ProjectPicker({ names, value, onChange }: { names: string[]; value: string | null; onChange: (name: string) => void }) {
  return (
    <ComboBox
      aria-label="Project"
      selectedKey={value}
      onSelectionChange={(key) => key !== null && onChange(String(key))}
      variant="secondary"
      className="w-48 shrink-0"
    >
      <ComboBox.InputGroup>
        <Input placeholder="Project" />
        <ComboBox.Trigger />
      </ComboBox.InputGroup>
      <ComboBox.Popover>
        <ListBox>
          {names.map((n) => (
            <ListBox.Item key={n} id={n} textValue={n}>
              {n}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  );
}

/**
 * Todos: one list for every visible project's todos, like a reminders app.
 * Add one for any project from the box at the top (N jumps there), or from a
 * project's own card; tick it off, edit it in place, delete it with Undo.
 * Done todos fold away under each project. Projects with open todos come
 * first, the one you added to most recently on top.
 */
export default function TodosView({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<string | null>(remembered);
  const [settling, setSettling] = useState<ReadonlySet<string>>(new Set());
  const [undo, setUndo] = useState<{ id: number; label: string; restore: () => void } | null>(null);
  const composer = useRef<HTMLInputElement>(null);
  // The latest todos, for Undo: it runs after other changes may have landed.
  const latest = useRef(items);
  useEffect(() => {
    latest.current = items;
  });

  const projects = useMemo(() => items.map((i) => ({ name: i.project.name, todos: i.project.todos })), [items]);
  const names = useMemo(() => projects.map((p) => p.name).sort((a, b) => a.localeCompare(b)), [projects]);
  const target = chosen && names.includes(chosen) ? chosen : defaultProject(projects, null);
  const groups = useMemo(() => todoGroups(projects, query, settling), [projects, query, settling]);

  const all = projects.flatMap((p) => p.todos ?? []);
  const openCount = all.filter((t) => !t.done).length;
  const doneCount = all.length - openCount;
  const openProjects = projects.filter((p) => (p.todos ?? []).some((t) => !t.done)).length;

  useShortcut(["n"], () => composer.current?.focus());

  // Undo goes away on its own after a few seconds.
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  const todosOf = (project: string, from: Item[] = items) => from.find((i) => i.project.name === project)?.project.todos ?? [];
  const save = (project: string, todos: TodoItem[]) => ctx.actions.setTodos(project, todos);

  const add = (project: string, value: string) => {
    if (!value.trim()) return;
    save(project, [...todosOf(project), makeTodo(value)]);
  };
  const addFromComposer = () => {
    if (!target || !text.trim()) return;
    add(target, text);
    remember(target);
    setText("");
  };

  const unsettle = (id: string) =>
    setSettling((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  const toggle = (project: string, t: TodoItem) => {
    save(
      project,
      todosOf(project).map((x) => (x.id === t.id ? { ...x, done: !x.done } : x))
    );
    if (t.done) return unsettle(t.id);
    // Ticked: it stays in place, checked, for a moment, then folds into Done.
    setSettling((prev) => new Set(prev).add(t.id));
    setTimeout(() => unsettle(t.id), SETTLE_MS);
  };

  const edit = (project: string, t: TodoItem, value: string) => save(project, todosOf(project).map((x) => (x.id === t.id ? { ...x, text: value } : x)));

  const remove = (project: string, ids: Set<string>, label: string) => {
    const todos = todosOf(project);
    const removed = todos.flatMap((todo, index) => (ids.has(todo.id) ? [{ todo, index }] : []));
    if (removed.length === 0) return;
    save(
      project,
      todos.filter((t) => !ids.has(t.id))
    );
    // A new id each time, so a second delete restarts the timer.
    setUndo((prev) => ({ id: (prev?.id ?? 0) + 1, label, restore: () => save(project, restoreTodos(todosOf(project, latest.current), removed)) }));
  };

  return (
    <>
      {/* No page header: the box to add a todo leads. The heading stays for screen readers. */}
      <h1 className="sr-only">Todos</h1>
      <PageBody>
        <div className="max-w-3xl">
          {/* The composer: what to do, and for which project. */}
          <Card className="flex flex-wrap items-center gap-2 p-2 pl-4 transition-colors focus-within:border-brand">
            <Plus aria-hidden size={18} strokeWidth={1.75} className="shrink-0 text-fg-3" />
            <input
              ref={composer}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addFromComposer();
                if (e.key === "Escape" && text) {
                  e.stopPropagation();
                  setText("");
                }
              }}
              maxLength={MAX_CHARS}
              placeholder="Add a todo"
              aria-label="New todo"
              aria-keyshortcuts="N"
              className="min-w-40 flex-1 bg-transparent py-1.5 text-[14px] text-fg outline-none placeholder:text-fg-3"
            />
            <ProjectPicker names={names} value={target} onChange={setChosen} />
            <Button variant="primary" size="sm" disabled={!text.trim() || !target} onClick={addFromComposer}>
              Add
            </Button>
          </Card>

          {all.length === 0 ? (
            <Card className="mt-6">
              <EmptyState icon={ListTodo} title="No todos yet">
                Add one above for any project. Todos also show on the project&apos;s page and, while open, on the Dashboard.
              </EmptyState>
            </Card>
          ) : (
            <>
              <div className="mt-6 mb-4 flex min-h-9 flex-wrap items-center justify-between gap-3">
                <p className="text-[12.5px] text-fg-2 tabular-nums">
                  {openCount > 0 ? `${openCount} open in ${plural(openProjects, "project")}` : "Nothing open"}
                  {doneCount > 0 && <span className="text-fg-3"> · {doneCount} done</span>}
                </p>
                {all.length >= SEARCH_FROM && (
                  <span className="relative">
                    <SearchField aria-label="Search todos" value={query} onChange={setQuery} variant="secondary" className="w-56">
                      <SearchField.Group>
                        <SearchField.SearchIcon />
                        <SearchField.Input placeholder="Search todos" className="pr-7" />
                      </SearchField.Group>
                    </SearchField>
                    {query && (
                      <button
                        type="button"
                        aria-label="Clear search"
                        title="Clear search"
                        onClick={() => setQuery("")}
                        className="absolute top-1/2 right-1.5 z-10 grid size-5 -translate-y-1/2 place-items-center rounded-full text-fg-3 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-brand"
                      >
                        <X aria-hidden size={13} strokeWidth={2.25} />
                      </button>
                    )}
                  </span>
                )}
              </div>

              {groups.length === 0 ? (
                <Card>
                  <EmptyState icon={ListTodo} title="No todos match">
                    Clear the search to see all {all.length}.
                  </EmptyState>
                </Card>
              ) : (
                <div className="space-y-7">
                  {groups.map((g) => (
                    <ProjectTodos
                      key={g.project}
                      group={g}
                      error={ctx.errors[g.project]}
                      onOpenProject={() => ctx.actions.open(g.project)}
                      onToggle={(t) => toggle(g.project, t)}
                      onEdit={(t, value) => edit(g.project, t, value)}
                      onDelete={(t) => remove(g.project, new Set([t.id]), `Deleted "${t.text}"`)}
                      onAdd={(value) => add(g.project, value)}
                      onClearDone={() => remove(g.project, new Set(g.done.map((t) => t.id)), `Cleared ${plural(g.done.length, "done todo")} from ${g.project}`)}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </PageBody>

      {/* Undo, for a few seconds after a delete or Clear done. */}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
        {undo && (
          <div key={undo.id} className="pointer-events-auto flex max-w-full items-center gap-4 rounded-full border border-line bg-surface py-1.5 pr-1.5 pl-5 text-[13px] text-fg shadow-lg">
            <span className="min-w-0 truncate">{undo.label}</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                undo.restore();
                setUndo(null);
              }}
            >
              Undo
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
