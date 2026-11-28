import { NextRequest, NextResponse } from "next/server";
import { account } from "@/lib/account";
import { rejectNonLocal } from "@/lib/guard";

// GET /api/account[?fresh=1] — the GitHub account gh is signed in to (else git's user.name), for the account menu.
export async function GET(request: NextRequest) {
  const rejected = rejectNonLocal(request, { write: false });
  if (rejected) return rejected;
  return NextResponse.json(await account({ fresh: request.nextUrl.searchParams.get("fresh") === "1" }));
}
