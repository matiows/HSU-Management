import type { Prisma } from "@prisma/client";
import type { TermDates, TermSurroundings } from "@/lib/catalog-rules";
import { db } from "@/lib/db";

/**
 * One saved term with what its automatic opening times depend on (see `withWindows` in
 * term-rules.ts, which does the same for a list of every term). `term` may hold dates and courses
 * that aren't saved yet.
 */
export async function withWindow<T extends TermDates & { id: string; termCourses: readonly unknown[] }>(
  term: T,
  client: Prisma.TransactionClient = db,
): Promise<T & TermSurroundings> {
  const previous = await client.term.findFirst({
    where: { id: { not: term.id }, startsOn: { lt: term.startsOn } },
    orderBy: { startsOn: "desc" },
    select: { startsOn: true, endsOn: true },
  });
  return { ...term, previous, hasCourses: term.termCourses.length > 0 };
}
