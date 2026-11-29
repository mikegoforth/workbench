import path from "node:path";
import { describe, expect, it } from "vitest";
import { contextMenuLines } from "./contextMenu";

const abs = path.resolve("/projects/app");

describe("contextMenuLines", () => {
  it("turns each kind of line into what the app does with it", () => {
    expect(
      contextMenuLines([
        { label: "Open", id: "open" },
        { label: "Pull", id: "pull", enabled: false },
        { separator: true },
        { label: "Reveal in Finder", reveal: abs },
        { label: "Copy Path", copy: abs },
        { label: "View on GitHub", url: "https://github.com/me/app" },
      ])
    ).toEqual([
      { label: "Open", enabled: true, effect: { kind: "choose", id: "open" } },
      { label: "Pull", enabled: false, effect: { kind: "choose", id: "pull" } },
      { separator: true },
      { label: "Reveal in Finder", enabled: true, effect: { kind: "reveal", path: abs } },
      { label: "Copy Path", enabled: true, effect: { kind: "copy", text: abs } },
      { label: "View on GitHub", enabled: true, effect: { kind: "url", url: "https://github.com/me/app" } },
    ]);
  });

  it("drops separators at either end and repeated ones", () => {
    const lines = contextMenuLines([{ separator: true }, { label: "A", id: "a" }, { separator: true }, { separator: true }, { label: "B", id: "b" }, { separator: true }]);
    expect(lines?.map((l) => ("separator" in l ? "-" : l.label))).toEqual(["A", "-", "B"]);
  });

  it.each([
    ["not a list", { label: "A", id: "a" }],
    ["an empty menu", []],
    ["only separators", [{ separator: true }]],
    ["a line without a label", [{ id: "a" }]],
    ["a line that does nothing", [{ label: "A" }]],
    ["a relative path to reveal", [{ label: "Reveal", reveal: "../secrets" }]],
    ["a link that isn't a web page", [{ label: "Open", url: "file:///etc/passwd" }]],
    ["a javascript: link", [{ label: "Open", url: "javascript:alert(1)" }]],
    ["an overlong label", [{ label: "x".repeat(121), id: "a" }]],
    ["too many lines", Array.from({ length: 31 }, (_, i) => ({ label: `L${i}`, id: `l${i}` }))],
    ["something that isn't an object", ["Open"]],
  ])("refuses %s", (_what, items) => {
    expect(contextMenuLines(items)).toBeNull();
  });
});
