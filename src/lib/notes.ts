import fs from "fs";
import path from "path";
import { dataDir } from "./dataDir";
import type { NotesData, TodoItem } from "./types";

const notesFile = () => path.join(dataDir(), "notes.json");

// What a project's notes can hold, as the API and a restored backup accept it.
export const MAX_NOTES_CHARS = 100_000;
export const MAX_TODOS = 500;
export const MAX_TODO_CHARS = 2_000;

export function isTodo(t: unknown): t is TodoItem {
  const todo = t as TodoItem;
  return (
    !!todo &&
    typeof todo.id === "string" &&
    typeof todo.text === "string" &&
    todo.text.length <= MAX_TODO_CHARS &&
    typeof todo.done === "boolean" &&
    typeof todo.createdAt === "string"
  );
}

/**
 * Notes as saved (in notes.json or a backup), keeping only well-formed
 * projects: notes up to MAX_NOTES_CHARS and up to MAX_TODOS todos each, with
 * no other fields. Projects with neither are left out.
 */
export function sanitizeNotes(raw: unknown): NotesData {
  const out: NotesData = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [name, entry] of Object.entries(raw)) {
    if (!name || name === "__proto__" || !entry || typeof entry !== "object") continue;
    const { notes, todos } = entry as { notes?: unknown; todos?: unknown };
    const text = typeof notes === "string" && notes.length <= MAX_NOTES_CHARS ? notes : "";
    const list = Array.isArray(todos) ? todos.filter(isTodo).slice(0, MAX_TODOS).map(({ id, text, done, createdAt }) => ({ id, text, done, createdAt })) : [];
    if (text || list.length > 0) out[name] = { notes: text, todos: list };
  }
  return out;
}

export function readNotes(): NotesData {
  try {
    if (!fs.existsSync(notesFile())) {
      return {};
    }
    return JSON.parse(fs.readFileSync(notesFile(), "utf-8"));
  } catch {
    return {};
  }
}

export function writeNotes(data: NotesData): void {
  const dir = path.dirname(notesFile());
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(notesFile(), JSON.stringify(data, null, 2));
}
