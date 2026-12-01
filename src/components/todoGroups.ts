import type { TodoItem } from "@/lib/types";

/*
 * The Todos page's list, from every visible project's todos: one group per
 * project, the project you added to most recently first, each with its open
 * todos in the order they were added and its done ones apart. Pure, so it's
 * tested without the page.
 */

export interface TodoGroup {
  project: string;
  /** Open, as added; a todo just ticked stays here a moment (see `settling`). */
  open: TodoItem[];
  done: TodoItem[];
}

const newest = (todos: TodoItem[]) => todos.reduce((t, x) => Math.max(t, Date.parse(x.createdAt) || 0), 0);

/**
 * Groups for the projects that have todos matching `query` (a todo's text, or
 * the project's name, which keeps all of it). Projects with open todos come
 * first, by their newest open todo; then the ones with only done todos, by name.
 * `settling` holds ids just ticked done, kept in the open list so they don't
 * jump away under the pointer.
 */
export function todoGroups(projects: { name: string; todos?: TodoItem[] }[], query = "", settling: ReadonlySet<string> = new Set()): TodoGroup[] {
  const q = query.trim().toLowerCase();
  const groups: (TodoGroup & { latest: number })[] = [];
  for (const p of projects) {
    const all = p.todos ?? [];
    const todos = !q || p.name.toLowerCase().includes(q) ? all : all.filter((t) => t.text.toLowerCase().includes(q));
    if (todos.length === 0) continue;
    const open = todos.filter((t) => !t.done || settling.has(t.id));
    const done = todos.filter((t) => t.done && !settling.has(t.id));
    groups.push({ project: p.name, open, done, latest: newest(open) });
  }
  return groups
    .sort((a, b) => Number(b.open.length > 0) - Number(a.open.length > 0) || b.latest - a.latest || a.project.localeCompare(b.project))
    .map(({ project, open, done }) => ({ project, open, done }));
}

/** Where the composer adds: the project you used last, else the one you added to most recently, else the first. */
export function defaultProject(projects: { name: string; todos?: TodoItem[] }[], remembered: string | null): string | null {
  if (remembered && projects.some((p) => p.name === remembered)) return remembered;
  const withTodos = projects.filter((p) => (p.todos ?? []).length > 0).sort((a, b) => newest(b.todos!) - newest(a.todos!));
  return withTodos[0]?.name ?? [...projects].map((p) => p.name).sort((a, b) => a.localeCompare(b))[0] ?? null;
}

/** A new open todo. */
export function makeTodo(text: string, id: string = crypto.randomUUID(), now: Date = new Date()): TodoItem {
  return { id, text: text.trim(), done: false, createdAt: now.toISOString() };
}

/** Put removed todos back where they were, keeping anything changed since; ones already back are skipped. */
export function restoreTodos(current: TodoItem[], removed: { todo: TodoItem; index: number }[]): TodoItem[] {
  const out = [...current];
  for (const { todo, index } of [...removed].sort((a, b) => a.index - b.index)) {
    if (out.some((t) => t.id === todo.id)) continue;
    out.splice(Math.min(index, out.length), 0, todo);
  }
  return out;
}
