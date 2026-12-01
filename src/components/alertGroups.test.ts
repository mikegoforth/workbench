import { describe, expect, it } from "vitest";
import type { NextStep } from "@/lib/attention";
import { alertGroups, kindOf } from "./alertGroups";

const step = (project: string, reason: string, severity: "nogo" | "hold" = "hold"): NextStep => ({ key: `${project}/${reason}`, project, severity, reason, label: reason, action: null });

describe("kindOf", () => {
  it("sorts every reason into a kind", () => {
    expect(["containers", "container:web/db", "ci", "conflict", "review", "behind", "ahead", "diverged", "exposed"].map(kindOf)).toEqual([
      "containers",
      "containers",
      "ci",
      "conflict",
      "review",
      "sync",
      "sync",
      "sync",
      "network",
    ]);
  });
});

describe("alertGroups", () => {
  it("groups by kind in a fixed order, failing kinds first, keeping the steps' order", () => {
    const groups = alertGroups([
      step("web", "behind"),
      step("api", "ci", "nogo"),
      step("api", "ahead"),
      step("web", "exposed"),
      step("db", "container:db/pg", "nogo"),
    ]);
    expect(groups.map((g) => [g.kind, g.severity, g.steps.map((s) => s.project)])).toEqual([
      ["containers", "nogo", ["db"]],
      ["ci", "nogo", ["api"]],
      ["sync", "hold", ["web", "api"]],
      ["network", "hold", ["web"]],
    ]);
  });

  it("is empty when nothing is open", () => {
    expect(alertGroups([])).toEqual([]);
  });
});
