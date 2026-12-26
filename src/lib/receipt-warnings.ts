import type { Prisma, RegistrationChoice, StudentSource } from "@prisma/client";
import { COURSE_CHANGE } from "@/lib/course-change-rules";
import { madeWithExistingForm } from "@/lib/receipt-warning-rules";

// What staff are warned about on a receipt (Slice 7). For staff only. Read in the same transaction as
// the receipts themselves (`readAtOnce`): the students may cancel meanwhile. Nothing here is stored.

/**
 * Of these receipts, the ones whose file is exactly the same as an earlier receipt's, each with those
 * earlier ones. The time they came in decides which is earlier, and the id when it is the same
 * moment, as in the review list. One query, however many receipts. A file without a fingerprint is
 * never the same as another.
 */
export async function sameFileBefore(tx: Prisma.TransactionClient, receiptIds: readonly string[]): Promise<Map<string, string[]>> {
  if (receiptIds.length === 0) return new Map();
  const pairs = await tx.$queryRaw<{ id: string; earlierId: string }[]>`
    SELECT receipt."id", earlier."id" AS "earlierId"
    FROM "PaymentSubmission" receipt
    JOIN "StoredFile" file ON file."id" = receipt."receiptFileId"
    JOIN "StoredFile" same ON same."sha256" = file."sha256"
    JOIN "PaymentSubmission" earlier ON earlier."receiptFileId" = same."id"
    WHERE receipt."id" = ANY(${receiptIds})
      AND (earlier."createdAt", earlier."id") < (receipt."createdAt", receipt."id")`;
  const before = new Map<string, string[]>();
  for (const { id, earlierId } of pairs) before.set(id, [...(before.get(id) ?? []), earlierId]);
  return before;
}

/** The registration of a receipt, and how many its student has now, this one included. */
type Registered = {
  id: string;
  choice: RegistrationChoice;
  createdAt: Date;
  student: { id: string; source: StudentSource; _count: { registrations: number } };
};

/** Nothing on file but a registration from the Existing form: there they chose from every course. */
export async function choseWithNothingOnFile(tx: Prisma.TransactionClient, registration: Registered): Promise<boolean> {
  const { id, choice, createdAt, student } = registration;
  if (student._count.registrations > 1) return false;
  const gone = await tx.auditEntry.findMany({
    where: { entityType: "Registration", entityId: { not: id }, before: { path: ["studentId"], equals: student.id } },
    select: { createdAt: true },
  });
  return madeWithExistingForm({
    source: student.source,
    choice: await choiceAtFirst(tx, id, choice),
    registeredAt: createdAt,
    goneEntries: gone.map((entry) => entry.createdAt),
  });
}

/** What the form wrote: staff may have changed the course since, and the choice with it (`changeCourse`). */
async function choiceAtFirst(tx: Prisma.TransactionClient, registrationId: string, choice: RegistrationChoice): Promise<RegistrationChoice> {
  const firstChange = await tx.auditEntry.findFirst({
    where: { action: COURSE_CHANGE, entityType: "Registration", entityId: registrationId },
    orderBy: { createdAt: "asc" },
    select: { before: true },
  });
  return firstChange ? (firstChange.before as { choice: RegistrationChoice }).choice : choice;
}
