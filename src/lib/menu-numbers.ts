import type { StaffRole } from "@prisma/client";
import { readAtOnce } from "@/lib/db";
import { studentsToEnroll } from "@/lib/enrollment";
import { together } from "@/lib/home-rules";
import type { MenuNumbers } from "@/lib/menu-rules";
import { receiptsToReview } from "@/lib/payments";
import { canAccess, canMarkEnrolled } from "@/lib/permissions";
import { coveredToTell, scholarshipsToDecide } from "@/lib/scholarships";
import { currentAndNext } from "@/lib/term-rules";

/**
 * The numbers in this role's menu, all from one moment and counted by the lists themselves, as on Home. What a
 * role can't work on isn't even read. Throws when the database doesn't answer: never a 0 that isn't true.
 */
export async function menuNumbers(role: StaffRole, now = new Date()): Promise<MenuNumbers> {
  return readAtOnce(async (tx) => {
    const numbers: MenuNumbers = {};
    if (canAccess(role, "paymentReview")) numbers.paymentReview = (await receiptsToReview(tx)).count;
    if (canAccess(role, "scholarshipReview")) {
      numbers.scholarshipReview = together(await scholarshipsToDecide(tx), await coveredToTell(tx)).count;
    }
    if (canMarkEnrolled(role)) {
      // The same two terms as on Home, in one number.
      const everyTerm = await tx.term.findMany({ select: { id: true, startsOn: true } });
      numbers.hsuEnrollment = 0;
      for (const { id } of currentAndNext(everyTerm, now)) numbers.hsuEnrollment += (await studentsToEnroll(tx, id)).count;
    }
    return numbers;
  });
}
