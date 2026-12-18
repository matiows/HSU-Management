import { createHmac } from "node:crypto";
import { db } from "@/lib/db";

/** Existing-form search limit: 30 searches per 10 minutes per device / network. */
export const SEARCH_LIMIT_MAX = 30;
export const SEARCH_LIMIT_WINDOW_MS = 10 * 60 * 1000;

/** Client network address. On Vercel the first `x-forwarded-for` value is the client. */
export function clientAddressFrom(headers: Pick<Headers, "get">): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  const real = headers.get("x-real-ip")?.trim();
  return real || "unknown";
}

/** HMAC of the address so the raw IP is never stored. */
export function searchLimitKey(address: string, secret = process.env.SEARCH_LIMIT_SECRET): string {
  if (!secret) throw new Error("SEARCH_LIMIT_SECRET is not set.");
  return createHmac("sha256", secret).update(address).digest("hex");
}

/**
 * Counts one search for this address and says whether it may run.
 * One atomic upsert: a window older than 10 minutes restarts at 1.
 */
export async function takeSearch(address: string, now = new Date()): Promise<boolean> {
  const keyHash = searchLimitKey(address);
  const cutoff = new Date(now.getTime() - SEARCH_LIMIT_WINDOW_MS);
  const rows = await db.$queryRaw<{ searches: number }[]>`
    INSERT INTO "SearchLimit" ("keyHash", "searches", "windowStart", "updatedAt")
    VALUES (${keyHash}, 1, ${now}, ${now})
    ON CONFLICT ("keyHash") DO UPDATE SET
      "searches" = CASE WHEN "SearchLimit"."windowStart" <= ${cutoff} THEN 1 ELSE "SearchLimit"."searches" + 1 END,
      "windowStart" = CASE WHEN "SearchLimit"."windowStart" <= ${cutoff} THEN ${now} ELSE "SearchLimit"."windowStart" END,
      "updatedAt" = ${now}
    RETURNING "searches"`;
  return rows[0].searches <= SEARCH_LIMIT_MAX;
}
