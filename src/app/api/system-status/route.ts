import { connection, NextRequest, NextResponse } from "next/server";
import { rejectNonLocal } from "@/lib/guard";
import { systemStatus } from "@/lib/systemStatus";

// GET /api/system-status[?fresh=1] — the Status page's checks: GitHub, your gh access, Docker, Git, project folders, Workbench's data.
export async function GET(request: NextRequest) {
  await connection();
  const rejected = rejectNonLocal(request, { write: false });
  if (rejected) return rejected;
  try {
    return NextResponse.json(await systemStatus({ fresh: request.nextUrl.searchParams.get("fresh") === "1" }));
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
