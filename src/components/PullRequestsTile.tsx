"use client";

import { GitPullRequest } from "lucide-react";
import { listCount } from "@/lib/pullRequestRows";
import type { PullRequestsState } from "./PullRequestsView";
import { Tile, TileFigure } from "./tiles";

/**
 * The Dashboard's Pull requests tile (1:1): how many wait on your review (the
 * sidebar's number), amber when any do, with your own open ones underneath.
 * Opens the Pull requests page.
 */
export default function PullRequestsTile({ prs, onOpen }: { prs: PullRequestsState; onOpen: () => void }) {
  const review = prs.data ? listCount(prs.data.review) : undefined;
  const mine = prs.data ? listCount(prs.data.authored) : undefined;
  const caption = prs.data
    ? [review ? "to review" : "Nothing to review", mine ? `${mine} yours open` : null].filter(Boolean).join(" · ")
    : prs.error
      ? "GitHub unavailable"
      : "Asking GitHub…";
  const said = prs.data ? `${review} waiting on your review${mine ? `, ${mine} of yours open` : ""}` : caption;
  return (
    <Tile icon={GitPullRequest} title="Pull requests" tone={review ? "warn" : "neutral"} onOpen={onOpen} label={`Pull requests: ${said}. Open Pull requests`}>
      <TileFigure value={review ?? "–"} caption={caption} tone={review ? "warn" : "neutral"} />
    </Tile>
  );
}
