import type { StaffRole } from "@prisma/client";
import { readAtOnce } from "@/lib/db";
import { studentsToEnroll } from "@/lib/enrollment";
import { enrollmentHref } from "@/lib/enrollment-rules";
import { homeLine, termDay, type HomeLine, type Waiting, type WaitingKind } from "@/lib/home-rules";
import { lateResultWarnings } from "@/lib/late-results";
import { studentsNotPaid } from "@/lib/not-paid";
import { receiptsToReview } from "@/lib/payments";
import { canAccess, canMarkEnrolled } from "@/lib/permissions";
import { coveredToTell, scholarshipsToDecide } from "@/lib/scholarships";
import { countTemporaryPasswords } from "@/lib/staff-accounts";
import { directoryHref, MISSING_RESULT } from "@/lib/student-directory-rules";
import { countRegisteredIn, resultsMissingIn } from "@/lib/students";
import { currentAndNext, hasEnded, soonestFirst, termName } from "@/lib/term-rules";

// Staff's Home (dashboard): the two terms and what waits. Every number is counted in the file of the list
// it opens, with that list's own filter.

/** One of the two terms, with how many are registered. */
export type HomeTerm = { name: string; day: string; count: number; href: string };
export type HomeNumbers = { terms: HomeTerm[]; waiting: HomeLine[] };

/**
 * What this role sees on Home, all from one moment. What a role can't open or work on isn't even read.
 * Throws when the database doesn't answer: a number that couldn't be counted is never a 0.
 */
export async function homeNumbers(role: StaffRole, now = new Date()): Promise<HomeNumbers> {
  return readAtOnce(async (tx) => {
    const everyTerm = await tx.term.findMany({ select: { id: true, season: true, seasonNumber: true, startsOn: true, endsOn: true } });
    const terms = currentAndNext(everyTerm, now);

    const registered: HomeTerm[] = [];
    for (const term of terms) {
      const href = directoryHref({ q: "", page: 1, termId: term.id });
      registered.push({ name: termName(term), day: termDay(term, now), count: await countRegisteredIn(tx, term.id), href });
    }

    // In the order they stand on the page: work for staff first, then what waits for somebody else.
    const waiting: HomeLine[] = [];
    const add = (kind: WaitingKind, found: Waiting, href: string, about: { term?: (typeof terms)[number]; ended?: Date } = {}) => {
      if (found.count > 0) waiting.push(homeLine(kind, found, { href, now, ...about }));
    };
    if (canAccess(role, "paymentReview")) add("receipts", await receiptsToReview(tx), "/payments");
    if (canAccess(role, "scholarshipReview")) {
      add("scholarships", await scholarshipsToDecide(tx), "/scholarships");
      add("notTold", await coveredToTell(tx), "/scholarships/covered");
    }
    if (canMarkEnrolled(role)) {
      // The address names the term: after its halfway day HSU enrollment opens on the next one by itself.
      for (const term of terms) add("toEnroll", await studentsToEnroll(tx, term.id), enrollmentHref("waiting", { term: term.id }), { term });
    }
    if (canAccess(role, "resultsStatus")) {
      // Every term that is over, not only one of the two above: a result stays missing until somebody sets it.
      const ended = soonestFirst(everyTerm.filter((term) => hasEnded(term, now)));
      const missing = await resultsMissingIn(tx, ended.map(({ id }) => id));
      for (const term of ended) {
        const href = directoryHref({ q: "", page: 1, termId: term.id, result: MISSING_RESULT });
        add("resultsMissing", { count: missing.get(term.id) ?? 0, oldest: null }, href, { term, ended: term.endsOn });
      }
      add("lateResults", await lateResultWarnings(tx), "/students/late-results");
    }
    if (canAccess(role, "paymentReview")) add("notPaid", await studentsNotPaid(tx), "/payments/not-paid");
    if (canAccess(role, "staffAccounts")) {
      add("temporaryPasswords", { count: await countTemporaryPasswords(tx), oldest: null }, "/staff-accounts");
    }
    return { terms: registered, waiting };
  });
}
