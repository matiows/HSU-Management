import { NextResponse, type NextRequest } from "next/server";
import { sessionClient } from "@/lib/staff-session";
import { isAuthConfigured } from "@/lib/supabase";

// Pages can't clear cookies, so they send deactivated staff here to be signed out.
export async function GET(request: NextRequest) {
  if (isAuthConfigured()) await (await sessionClient()).auth.signOut({ scope: "local" });
  const reason = request.nextUrl.searchParams.get("reason") === "deactivated" ? "deactivated" : "signed-out";
  // Relative, so it stays on whatever host the visitor used.
  return new NextResponse(null, { status: 303, headers: { Location: `/?reason=${reason}` } });
}
