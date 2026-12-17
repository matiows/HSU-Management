/**
 * Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}` when CRON_SECRET
 * is set in the project. Local/manual runs use the same header.
 */
export function isAuthorizedCronRequest(headers: Headers): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = headers.get("authorization");
  return auth === `Bearer ${secret}`;
}
