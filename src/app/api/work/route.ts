import { NextRequest, NextResponse } from "next/server";
import { rejectNonLocal } from "@/lib/guard";
import { parseDays, workLog } from "@/lib/workLog";

// GET /api/work[?days=120][&fresh=1] — your commits across every project, newest first, for the Dashboard's calendar.
export async function GET(request: NextRequest) {
  const rejected = rejectNonLocal(request, { write: false });
  if (rejected) return rejected;
  const params = request.nextUrl.searchParams;
  try {
    return NextResponse.json(await workLog({ days: parseDays(params.get("days")), fresh: params.get("fresh") === "1" }));
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
