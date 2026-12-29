import type { PaymentStatus, Prisma, StudentStatus } from "@prisma/client";
import { undoActor } from "@/lib/admin-actor";
import { auditedChangeIn } from "@/lib/audit";
import { parseCancelReason } from "@/lib/cancel-rules";
import { formatAddis } from "@/lib/catalog-rules";
import { db, readAtOnce } from "@/lib/db";
import { canBeUndone, COVERED_BY_NOW, reviewedText } from "@/lib/payment-rules";
import { NEW_RECEIPT_CAME, NEWEST_FIRST, receiptOwner, REGISTRATION_CANCELLED } from "@/lib/payments";
import { lockRegistration, lockStudentStatus } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import { COVER } from "@/lib/scholarship-review-rules";
import { notAsConfirmed, statusAfterUndo, type StatusAfterUndo, type UndoSeen } from "@/lib/undo-rules";

// An Admin undoes an approval made by mistake (Slice 7): what the popup says, and the undo itself.
// The rules are in `undo-rules.ts`. Taking back a decline is `backToReview` in `payments.ts`.

/** Never rename: "Also delete this student" finds out with it whether a payment was ever approved. */
const APPROVE = "registration.approveReceipt";
const UNDO = "registration.undoApproval";

const NOT_ANY_MORE = "This approval can't be undone any more. Nothing was changed.";

const receiptSelect = {
  id: true,
  registrationId: true,
  status: true,
  reviewedAt: true,
  reviewedById: true,
  reviewedBy: { select: { name: true } },
  statusBeforeApproval: true,
  registration: {
    select: {
      studentId: true,
      paymentStatus: true,
      student: { select: { status: true } },
      payments: { select: { id: true }, orderBy: NEWEST_FIRST, take: 1 },
    },
  },
} satisfies Prisma.PaymentSubmissionSelect;

type Receipt = Prisma.PaymentSubmissionGetPayload<{ select: typeof receiptSelect }>;

const isNewest = ({ id, registration }: Receipt) => registration.payments[0]?.id === id;
const undoable = (receipt: Receipt) =>
  canBeUndone({ status: receipt.status, newest: isNewest(receipt), paymentStatus: receipt.registration.paymentStatus });

/**
 * What an undo of this receipt's last approval does to the student's status. Later changes are found
 * in the history, by its own times: an entry is written under the student's lock, so their order is
 * the order in which things happened.
 */
async function statusPlan(tx: Prisma.TransactionClient, receipt: Receipt, now: StudentStatus): Promise<StatusAfterUndo> {
  const { studentId } = receipt.registration;
  const approval = await tx.auditEntry.findFirst({
    where: { action: APPROVE, entityId: receipt.registrationId, before: { path: ["paymentId"], equals: receipt.id } },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true },
  });
  // Without it nobody can say what came after.
  if (!approval) return statusAfterUndo({ now, before: null, setSince: false, paidSince: false, coveredSince: false });

  const since = { id: { not: approval.id }, createdAt: { gte: approval.createdAt } } satisfies Prisma.AuditEntryWhereInput;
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
      where: { id: { in: later.map(({ entityId }) => entityId), not: receipt.registrationId }, paymentStatus },
    });
    return still > 0;
  };
  return statusAfterUndo({
    now,
    before: receipt.statusBeforeApproval,
    setSince: setSince > 0,
    paidSince: await another(APPROVE, "APPROVED"),
    coveredSince: await another(COVER, "COVERED_BY_SCHOLARSHIP"),
  });
}

/** What the popup is built from. */
export type UndoOffer = { approvedAt: string | null; status: StatusAfterUndo };

/** For the button "Undo approval"; null for staff who may not, and for a receipt whose approval can't be undone. */
export async function undoOffer(actorId: string, receiptId: string): Promise<UndoOffer | null> {
  if (!(await undoActor(actorId)).ok) return null;
  return readAtOnce(async (tx) => {
    const receipt = await tx.paymentSubmission.findUnique({ where: { id: receiptId }, select: receiptSelect });
    if (!receipt || !undoable(receipt)) return null;
    return {
      approvedAt: receipt.reviewedAt?.toISOString() ?? null,
      status: await statusPlan(tx, receipt, receipt.registration.student.status),
    };
  });
}

export type UndoInput = {
  /** For staff only; it is in the student's change history. */
  reason: string;
  /** What the popup said. */
  seen: UndoSeen;
};

/**
 * An Admin or Super Admin undoes an approval: the receipt waits for review again in its old place, the
 * registration is no longer paid, and the student's status goes back, unless something came after the
 * approval (`statusAfterUndo`). Who approved it leaves the receipt but stays in the history. All of it
 * or nothing, in the locks and the order of `approveReceipt`, and only what the popup said.
 */
export async function undoApproval(
  actorId: string,
  receiptId: string,
  { reason: written, seen }: UndoInput,
): Promise<Result<{ studentId: string }>> {
  const actor = await undoActor(actorId);
  if (!actor.ok) return actor;
  const reason = parseCancelReason(written);
  if (!reason.ok) return reason;
  const owner = await receiptOwner(receiptId);
  if (!owner) return fail(REGISTRATION_CANCELLED);
  const { registrationId, studentId } = owner;

  return db.$transaction(async (tx) => {
    const registration = await lockRegistration(tx, registrationId);
    if (!registration) return fail(REGISTRATION_CANCELLED);
    const studentStatus = await lockStudentStatus(tx, studentId);
    const receipt = await tx.paymentSubmission.findUniqueOrThrow({ where: { id: receiptId }, select: receiptSelect });
    const refused = await whyNotUndone(tx, receipt, seen);
    if (refused) return fail(refused);
    const status = await statusPlan(tx, receipt, studentStatus);
    const changed = notAsConfirmed(seen, status);
    if (changed) return fail(changed);

    await auditedChangeIn(
      tx,
      { staffUserId: actor.value.id, action: UNDO, entityType: "Registration", entityId: registrationId },
      async () => {
        await tx.paymentSubmission.update({
          where: { id: receiptId, status: "APPROVED" },
          data: {
            status: "PENDING",
            reviewedById: null,
            reviewedAt: null,
            statusBeforeApproval: null,
            // The registration may have moved to a term with another fee since.
            amountExpected: registration.amountDue,
          },
        });
        await tx.registration.update({ where: { id: registrationId }, data: { paymentStatus: "PENDING_REVIEW" } });
        if (status.to !== status.from) await tx.student.update({ where: { id: studentId }, data: { status: status.to } });
        const ids = { studentId, paymentId: receiptId };
        const { reviewedById, reviewedAt, statusBeforeApproval } = receipt;
        return {
          before: {
            ...ids,
            receiptStatus: "APPROVED",
            paymentStatus: registration.paymentStatus,
            studentStatus: status.from,
            reviewedById,
            reviewedAt,
            statusBeforeApproval,
          },
          after: { ...ids, receiptStatus: "PENDING", paymentStatus: "PENDING_REVIEW", studentStatus: status.to, reason: reason.value },
          result: undefined,
        };
      },
    );
    return ok({ studentId });
  });
}

/** Why there is nothing (left) to undo, or null. Under the registration's lock. */
async function whyNotUndone(tx: Prisma.TransactionClient, receipt: Receipt, seen: UndoSeen): Promise<string | null> {
  if (receipt.status !== "APPROVED") {
    const undone = await tx.auditEntry.findFirst({
      where: { action: UNDO, entityId: receipt.registrationId, before: { path: ["paymentId"], equals: receipt.id } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, staffUser: { select: { name: true } } },
    });
    if (!undone) return NOT_ANY_MORE;
    return `This approval was already undone by ${undone.staffUser?.name ?? "a staff member"}, ${formatAddis(undone.createdAt)}. Nothing was changed.`;
  }
  if (receipt.registration.paymentStatus === "COVERED_BY_SCHOLARSHIP") return COVERED_BY_NOW;
  if (!undoable(receipt)) return isNewest(receipt) ? NOT_ANY_MORE : NEW_RECEIPT_CAME;
  if ((receipt.reviewedAt?.toISOString() ?? null) !== seen.approvedAt) {
    return `This receipt was reviewed again since you opened it. ${reviewedText(receipt)}. Nothing was changed.`;
  }
  return null;
}
