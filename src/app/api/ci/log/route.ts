import { NextRequest, NextResponse } from "next/server";
import { CiError, failedLog, parseRun } from "@/lib/ci";
import { rejectNonLocal } from "@/lib/guard";

// GET /api/ci/log?repo=<owner/name>&run=<id> — the failed jobs' log of a failing Actions run from the latest CI.
export async function GET(request: NextRequest) {
  const rejected = rejectNonLocal(request, { write: false });
  if (rejected) return rejected;

  const params = request.nextUrl.searchParams;
  const target = parseRun(params.get("repo"), params.get("run"));
  if (!target) return NextResponse.json({ error: "Expected repo (owner/name) and run (a run id)", reason: "failed" }, { status: 400 });

  try {
    return NextResponse.json(await failedLog(target.repo, target.id));
  } catch (error) {
    if (error instanceof CiError) return NextResponse.json({ error: error.message, reason: error.reason }, { status: error.status });
    return NextResponse.json({ error: (error as Error).message, reason: "failed" }, { status: 500 });
  }
}
