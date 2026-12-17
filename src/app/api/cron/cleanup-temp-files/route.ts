import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { cleanupAbandonedTemps } from "@/lib/storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Daily job: delete abandoned receipt uploads under `tmp/` older than 24 hours. */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request.headers)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await cleanupAbandonedTemps();
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }
  return NextResponse.json({ deleted: result.value.deleted });
}
