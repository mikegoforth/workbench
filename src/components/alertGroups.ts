import type { NextStep } from "@/lib/attention";

/*
 * The Alerts page's inbox: every open issue (from nextSteps) sorted into the
 * kind of problem it is, so like problems sit together with one way to deal
 * with them (Pull all for branches behind, the Checks page for CI). Failing
 * kinds come first. Pure, so it's tested without the page.
 */

export type AlertKind = "containers" | "ci" | "conflict" | "review" | "sync" | "network";

export interface AlertGroup {
  kind: AlertKind;
  severity: "nogo" | "hold";
  steps: NextStep[];
}

/** The order kinds show in: what's broken, then what's waiting on you. */
export const KINDS: AlertKind[] = ["containers", "ci", "conflict", "review", "sync", "network"];

/** The kind of problem a step's reason is. */
export function kindOf(reason: string): AlertKind {
  if (reason === "containers" || reason.startsWith("container:")) return "containers";
  if (reason === "ci") return "ci";
  if (reason === "conflict") return "conflict";
  if (reason === "review") return "review";
  if (reason === "exposed") return "network";
  return "sync";
}

/** Steps grouped by kind, in KINDS order, empty kinds left out; steps keep nextSteps' order inside a kind. */
export function alertGroups(steps: NextStep[]): AlertGroup[] {
  return KINDS.map((kind) => {
    const of = steps.filter((s) => kindOf(s.reason) === kind);
    return { kind, severity: of.some((s) => s.severity === "nogo") ? ("nogo" as const) : ("hold" as const), steps: of };
  }).filter((g) => g.steps.length > 0);
}
