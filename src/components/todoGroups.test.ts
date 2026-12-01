import { describe, expect, it } from "vitest";
import type { TodoItem } from "@/lib/types";
import { defaultProject, makeTodo, restoreTodos, todoGroups } from "./todoGroups";

const todo = (id: string, createdAt: string, done = false, text = `Todo ${id}`): TodoItem => ({ id, text, done, createdAt });

const projects = [
  { name: "web", todos: [todo("w1", "2026-11-20T10:00:00Z"), todo("w2", "2026-11-25T10:00:00Z"), todo("w3", "2026-11-26T10:00:00Z", true)] },
  { name: "api", todos: [todo("a1", "2026-11-28T10:00:00Z", false, "Rate limits")] },
  { name: "docs", todos: [todo("d1", "2026-11-29T10:00:00Z", true)] },
  { name: "empty", todos: [] },
  { name: "none" },
];

describe("todoGroups", () => {
  it("groups by project, newest open work first, done-only projects last, empty ones out", () => {
    const groups = todoGroups(projects);
    expect(groups.map((g) => g.project)).toEqual(["api", "web", "docs"]);
    expect(groups[1].open.map((t) => t.id)).toEqual(["w1", "w2"]);
    expect(groups[1].done.map((t) => t.id)).toEqual(["w3"]);
    expect(groups[2].open).toEqual([]);
  });

  it("matches a todo's text, or a project's name for all of its todos", () => {
    expect(todoGroups(projects, "rate").map((g) => [g.project, g.open.length])).toEqual([["api", 1]]);
    expect(todoGroups(projects, "WEB").map((g) => [g.project, g.open.length + g.done.length])).toEqual([["web", 3]]);
    expect(todoGroups(projects, "nothing")).toEqual([]);
  });

  it("keeps a just-ticked todo in the open list while it settles", () => {
    const ticked = [{ name: "web", todos: [todo("w1", "2026-11-20T10:00:00Z", true), todo("w2", "2026-11-25T10:00:00Z")] }];
    const [g] = todoGroups(ticked, "", new Set(["w1"]));
    expect(g.open.map((t) => [t.id, t.done])).toEqual([
      ["w1", true],
      ["w2", false],
    ]);
    expect(g.done).toEqual([]);
  });
});

describe("defaultProject", () => {
  it("prefers the remembered project, then the newest todo's, then the first by name", () => {
    expect(defaultProject(projects, "web")).toBe("web");
    expect(defaultProject(projects, "gone")).toBe("docs");
    expect(defaultProject([{ name: "zeta" }, { name: "alpha" }], null)).toBe("alpha");
    expect(defaultProject([], null)).toBeNull();
  });
});

describe("makeTodo", () => {
  it("makes an open todo with trimmed text", () => {
    expect(makeTodo("  Ship it  ", "id1", new Date("2026-11-29T12:00:00Z"))).toEqual({ id: "id1", text: "Ship it", done: false, createdAt: "2026-11-29T12:00:00.000Z" });
  });
});

describe("restoreTodos", () => {
  it("puts removed todos back at their places, keeping later changes", () => {
    const a = todo("a", "2026-11-01T00:00:00Z");
    const b = todo("b", "2026-11-02T00:00:00Z");
    const c = todo("c", "2026-11-03T00:00:00Z");
    const added = todo("n", "2026-11-04T00:00:00Z");
    expect(restoreTodos([a, c, added], [{ todo: b, index: 1 }]).map((t) => t.id)).toEqual(["a", "b", "c", "n"]);
    expect(restoreTodos([b], [{ todo: c, index: 2 }, { todo: a, index: 0 }]).map((t) => t.id)).toEqual(["a", "b", "c"]);
    expect(restoreTodos([a, b], [{ todo: b, index: 1 }]).map((t) => t.id)).toEqual(["a", "b"]);
  });
});
