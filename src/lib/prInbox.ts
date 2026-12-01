import type { PullRequestRow, PullRequests } from "./types";

// The Pull requests page's inbox: every open pull request that involves you,
// sorted by what's next for it rather than by how it involves you. Pure, so
// it's tested without the page (and safe to import in the browser).

export type PrStep = "review" | "fix" | "merge" | "waiting" | "draft";

/** The order steps show in: what you can do now first, what's waiting on others last. */
export const STEPS: PrStep[] = ["review", "fix", "merge", "waiting", "draft"];

export interface InboxRow {
  pr: PullRequestRow;
  step: PrStep;
  /** In a few words, why it's at this step ("Checks failing", "Approved, checks passing"). */
  why: string;
  /** How it involves you: asked to review, yours, or assigned to you. */
  source: "review" | "authored" | "assigned";
}

/** Reasons joined with " · ", only the first capitalized. */
const says = (...parts: (string | false)[]) => {
  const text = parts.filter(Boolean).join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const failing = (pr: PullRequestRow) => pr.checks === "FAILURE" || pr.checks === "ERROR";
const running = (pr: PullRequestRow) => pr.checks === "PENDING" || pr.checks === "EXPECTED";

/**
 * Where one PR is. Someone else's that you're asked to review (or assigned):
 * Review. Yours: a draft is a Draft; failing checks or changes requested is
 * Fix; approved, or in a repo that needs no review, with checks passing or
 * none, is Ready to merge; anything else waits on reviewers or running checks.
 */
export function stepOf(pr: PullRequestRow, source: InboxRow["source"]): { step: PrStep; why: string } {
  if (source === "review") return { step: "review", why: pr.draft ? "Review requested · draft" : "Review requested" };
  if (source === "assigned") return { step: "review", why: "Assigned to you" };

  if (pr.draft) return { step: "draft", why: failing(pr) ? "Draft · checks failing" : running(pr) ? "Draft · checks running" : "Draft" };

  const changes = pr.reviewDecision === "CHANGES_REQUESTED";
  if (changes || failing(pr)) {
    return { step: "fix", why: says(changes && "changes requested", failing(pr) && "checks failing") };
  }
  const reviewed = pr.reviewDecision === "APPROVED" || pr.reviewDecision === null;
  if (reviewed && !running(pr)) {
    const review = pr.reviewDecision === "APPROVED" ? "Approved" : "No review needed";
    return { step: "merge", why: pr.checks === "SUCCESS" ? `${review}, checks passing` : review };
  }
  return {
    step: "waiting",
    why: says(pr.reviewDecision === "REVIEW_REQUIRED" && "waiting on review", running(pr) && "checks running"),
  };
}

/** Every PR in the answer, by step in STEPS order (empty steps left out), most recently updated first within one. */
export function prInbox(data: Pick<PullRequests, "review" | "authored" | "assigned">): { step: PrStep; rows: InboxRow[] }[] {
  const rows: InboxRow[] = (["review", "authored", "assigned"] as const).flatMap((source) =>
    data[source].items.map((pr) => ({ pr, source, ...stepOf(pr, source) }))
  );
  return STEPS.map((step) => ({
    step,
    rows: rows.filter((r) => r.step === step).sort((a, b) => Date.parse(b.pr.updatedAt) - Date.parse(a.pr.updatedAt)),
  })).filter((g) => g.rows.length > 0);
}
