import { NextResponse, type NextRequest } from "next/server";
import { rejectNonLocal } from "@/lib/guard";

/** Methods that only read. Anything else is a write, and must be JSON. */
const READS = new Set(["GET", "HEAD", "OPTIONS"]);

// Every API request passes the localhost (and, in the desktop app, token)
// check here, and every write must send JSON, which another website can't
// without a CORS preflight that's never approved. Each route checks again, but
// a route that forgets (or treats a write as a read) is still covered.
export function proxy(request: NextRequest) {
  return rejectNonLocal(request, { write: !READS.has(request.method) }) ?? NextResponse.next();
}

export const config = {
  matcher: "/api/:path*",
};
