import type { PaymentStatus, Prisma, StudentStatus } from "@prisma/client";
import { COVER } from "@/lib/scholarship-review-rules";
import { statusAfterUndo, type StatusAfterUndo } from "@/lib/undo-rules";

// What happens to a student's status when something that made them Active is taken back: an approved
// payment, or a course that a scholarship covered. The rule is `statusAfterUndo` in `undo-rules.ts`.

/** Never rename: "Also delete this student" finds out with it whether a payment was ever approved. */
export const APPROVE = "registration.approveReceipt";

/**
 * Later changes are found in the history, by its own times: an entry is written under the student's lock,
 * so their order is the order in which things happened. `entry`: what in the history of this registration
 * is taken back; the newest of them counts. `before`: the status from just before it; null when nobody can
 * say. `now`: read under the student's lock, before anything is written.
 */
export async function statusPlan(
  tx: Prisma.TransactionClient,
  {
    studentId,
    registrationId,
    entry,
    before,
    now,
  }: {
    studentId: string;
    registrationId: string;
    entry: Prisma.AuditEntryWhereInput;
    before: StudentStatus | null;
    now: StudentStatus;
  },
): Promise<StatusAfterUndo> {
  const made = await tx.auditEntry.findFirst({
    where: { ...entry, entityId: registrationId },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true },
  });
  // Without it nobody can say what came after.
  if (!made) return statusAfterUndo({ now, before: null, setSince: false, paidSince: false, coveredSince: false });

  const since = { id: { not: made.id }, createdAt: { gte: made.createdAt } } satisfies Prisma.AuditEntryWhereInput;
  const setSince = await tx.auditEntry.count({
    where: { ...since, action: "student.setStatus", entityType: "Student", entityId: studentId },
  });
  /** Whether this happened to another course of theirs since, and still is so. */
  const another = async (action: string, paymentStatus: PaymentStatus): Promise<boolean> => {
    const later = await tx.auditEntry.findMany({
      where: { ...since, action, before: { path: ["studentId"], equals: studentId } },
      select: { entityId: true },
    });
    const still = await tx.registration.count({
      where: { id: { in: later.map(({ entityId }) => entityId), not: registrationId }, paymentStatus },
    });
    return still > 0;
  };
  return statusAfterUndo({
    now,
    before,
    setSince: setSince > 0,
    paidSince: await another(APPROVE, "APPROVED"),
    coveredSince: await another(COVER, "COVERED_BY_SCHOLARSHIP"),
  });
}
