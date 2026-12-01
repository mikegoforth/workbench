import { describe, expect, it } from "vitest";
import type { PullRequestList, PullRequestRow } from "./types";
import { prInbox, stepOf } from "./prInbox";

const pr = (number: number, extra: Partial<PullRequestRow> = {}): PullRequestRow => ({
  repo: "acme/web",
  repoUrl: "https://github.com/acme/web",
  number,
  title: `PR ${number}`,
  url: `https://github.com/acme/web/pull/${number}`,
  draft: false,
  author: "me",
  updatedAt: "2026-11-28T10:00:00Z",
  reviewDecision: "REVIEW_REQUIRED",
  checks: "SUCCESS",
  ...extra,
});
const list = (...items: PullRequestRow[]): PullRequestList => ({ items, total: items.length, truncated: false });

describe("stepOf", () => {
  it("puts someone else's PR you're asked about in Review", () => {
    expect(stepOf(pr(1), "review")).toEqual({ step: "review", why: "Review requested" });
    expect(stepOf(pr(2, { draft: true }), "review")).toEqual({ step: "review", why: "Review requested · draft" });
    expect(stepOf(pr(3), "assigned")).toEqual({ step: "review", why: "Assigned to you" });
  });

  it("sorts yours by what's next", () => {
    const cases: [Partial<PullRequestRow>, string, string][] = [
      [{ draft: true, checks: "FAILURE" }, "draft", "Draft · checks failing"],
      [{ checks: "FAILURE" }, "fix", "Checks failing"],
      [{ reviewDecision: "CHANGES_REQUESTED", checks: "ERROR" }, "fix", "Changes requested · checks failing"],
      [{ reviewDecision: "CHANGES_REQUESTED" }, "fix", "Changes requested"],
      [{ reviewDecision: "APPROVED" }, "merge", "Approved, checks passing"],
      [{ reviewDecision: "APPROVED", checks: null }, "merge", "Approved"],
      [{ reviewDecision: null, checks: "SUCCESS" }, "merge", "No review needed, checks passing"],
      [{ reviewDecision: "APPROVED", checks: "PENDING" }, "waiting", "Checks running"],
      [{ reviewDecision: "REVIEW_REQUIRED", checks: "EXPECTED" }, "waiting", "Waiting on review · checks running"],
      [{ reviewDecision: "REVIEW_REQUIRED" }, "waiting", "Waiting on review"],
    ];
    for (const [extra, step, why] of cases) expect(stepOf(pr(9, extra), "authored"), JSON.stringify(extra)).toEqual({ step, why });
  });
});

describe("prInbox", () => {
  it("groups by step in order, newest first inside a step, empty steps left out", () => {
    const groups = prInbox({
      review: list(pr(1, { updatedAt: "2026-11-27T10:00:00Z" }), pr(2, { updatedAt: "2026-11-28T12:00:00Z" })),
      authored: list(pr(3, { checks: "FAILURE" }), pr(4, { reviewDecision: "APPROVED" }), pr(5, { draft: true })),
      assigned: list(),
    });
    expect(groups.map((g) => [g.step, g.rows.map((r) => r.pr.number)])).toEqual([
      ["review", [2, 1]],
      ["fix", [3]],
      ["merge", [4]],
      ["draft", [5]],
    ]);
  });

  it("is empty with nothing open", () => {
    expect(prInbox({ review: list(), authored: list(), assigned: list() })).toEqual([]);
  });
});
