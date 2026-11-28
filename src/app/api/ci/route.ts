import { NextRequest, NextResponse } from "next/server";
import { CiError, ciStatus, parseRun, rerunFailed } from "@/lib/ci";
import { rejectNonLocal } from "@/lib/guard";

function errorResponse(error: unknown) {
  if (error instanceof CiError) return NextResponse.json({ error: error.message, reason: error.reason }, { status: error.status });
  return NextResponse.json({ error: (error as Error).message, reason: "failed" }, { status: 500 });
}

// GET /api/ci[?fresh=1] — CI for each repo's checked-out and default branch, and your open PRs.
export async function GET(request: NextRequest) {
  const rejected = rejectNonLocal(request, { write: false });
  if (rejected) return rejected;
  try {
    return NextResponse.json(await ciStatus({ fresh: request.nextUrl.searchParams.get("fresh") === "1" }));
  } catch (error) {
    return errorResponse(error);
  }
}

// POST /api/ci { action: "rerun", repo, run } — re-run the failed jobs of a failing Actions run
// from the latest CI. Starts CI on GitHub.
export async function POST(request: NextRequest) {
  const rejected = rejectNonLocal(request, { write: true });
  if (rejected) return rejected;

  let body: { action?: unknown; repo?: unknown; run?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON", reason: "failed" }, { status: 400 });
  }
  if (body?.action !== "rerun") return NextResponse.json({ error: "Unknown action", reason: "failed" }, { status: 400 });
  const target = parseRun(body.repo, body.run);
  if (!target) return NextResponse.json({ error: "Expected repo (owner/name) and run (a run id)", reason: "failed" }, { status: 400 });

  try {
    await rerunFailed(target.repo, target.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
