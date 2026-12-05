import type { Prisma, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";

export const MAX_FAILURES = 5;
export const WINDOW_MS = 15 * 60 * 1000;
export const LOCK_MS = 15 * 60 * 1000;

export type LimitState = { failures: number; windowStart: Date; lockedUntil: Date | null };

/** The counter after one more wrong password. */
export function afterFailure(current: LimitState | null, now: Date): LimitState {
  const windowOver = !current || now.getTime() - current.windowStart.getTime() >= WINDOW_MS;
  const failures = windowOver ? 1 : current.failures + 1;
  if (failures >= MAX_FAILURES) {
    return { failures: 0, windowStart: now, lockedUntil: new Date(now.getTime() + LOCK_MS) };
  }
  return {
    failures,
    windowStart: windowOver ? now : current.windowStart,
    lockedUntil: current?.lockedUntil ?? null,
  };
}

/** Whole minutes left to wait, or null when the email may try. */
export function minutesLocked(state: LimitState | null, now: Date): number | null {
  if (!state?.lockedUntil || state.lockedUntil <= now) return null;
  return Math.ceil((state.lockedUntil.getTime() - now.getTime()) / 60_000);
}

export function lockedMessage(minutes: number): string {
  return `Too many wrong passwords for this email. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

export async function lockedFor(email: string, now = new Date()): Promise<number | null> {
  return minutesLocked(await db.signInLimit.findUnique({ where: { email } }), now);
}

export async function recordFailure(email: string, now = new Date()): Promise<void> {
  await db.$transaction(async (tx) => {
    const next = afterFailure(await tx.signInLimit.findUnique({ where: { email } }), now);
    await tx.signInLimit.upsert({ where: { email }, create: { email, ...next }, update: next });
  });
}

export async function clearFailures(
  email: string,
  client: PrismaClient | Prisma.TransactionClient = db,
): Promise<void> {
  await client.signInLimit.deleteMany({ where: { email } });
}
