import type { Prisma, StaffUser } from "@prisma/client";
import { cancelActor, enrollmentActor, paymentsActor, scholarshipClaimActor, scholarshipsActor } from "@/lib/admin-actor";
import { auditedChangeIn } from "@/lib/audit";
import { staffCancelled } from "@/lib/cancelled-registrations";
import { db, readAtOnce } from "@/lib/db";
import { readyReason, type DeclineReason } from "@/lib/decline-rules";
import { fullStudentName } from "@/lib/existing-student-rules";
import { paymentPagePath } from "@/lib/paths";
import { lockRegistration } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import { isMessageKind, messageTexts, type MessageFacts } from "@/lib/staff-message-texts";
import {
  lastTold,
  receiptMessageKind,
  type MessageAbout,
  type ReadyMessage,
  type StudentMessageKind,
  type Told,
} from "@/lib/student-message-rules";

// Ready messages for students, and who took one to send it (Slice 7, table `StudentMessage`). Staff
// send them themselves; the site only remembers that somebody copied one or opened it in their email
// app. A new message: its text in `src/i18n`, who may send it in `SENT_BY`.

/** What a message needs from its registration. */
export const messageRegistrationSelect = {
  paymentStatus: true,
  paymentToken: true,
  amountDue: true,
  student: { select: { firstName: true, middleName: true, lastName: true, email: true, phone: true } },
  term: { select: { label: true } },
  termCourse: { select: { course: { select: { nameAm: true, nameEn: true } } } },
} satisfies Prisma.RegistrationSelect;

/** What `lastTold` needs. */
export const toldMessageSelect = {
  kind: true,
  createdAt: true,
  staffUser: { select: { name: true } },
} satisfies Prisma.StudentMessageSelect;

/**
 * Fills a message in for the box. `address` is the site's (`siteAddress()`), for the payment link;
 * null for a message without one. `startDate` and `newToHsu` are for `enrolledOnHsu`.
 */
export function readyMessage({
  about,
  registration,
  address,
  reason = null,
  startDate,
  newToHsu,
  told,
}: {
  about: MessageAbout;
  registration: Prisma.RegistrationGetPayload<{ select: typeof messageRegistrationSelect }>;
  address: string | null;
  reason?: DeclineReason | null;
  told: Told | null;
} & Pick<MessageFacts, "startDate" | "newToHsu">): ReadyMessage {
  const { student, term, termCourse, amountDue, paymentToken } = registration;
  return {
    about,
    texts: messageTexts(about.kind, {
      name: fullStudentName(student),
      courseNameAm: termCourse.course.nameAm,
      courseNameEn: termCourse.course.nameEn,
      termLabel: term.label,
      amountDue,
      // Without one the message has no link: an approval, or enrolled on HSU.
      link: address && paymentToken ? address + paymentPagePath(paymentToken) : "",
      reason,
      startDate,
      newToHsu,
    }),
    email: student.email?.trim() || null,
    phone: student.phone?.trim() || null,
    told,
  };
}

/**
 * Message 1 for an approved receipt or 2 for a declined one, for staff who review payments; null when
 * the receipt offers none (any more). Of the reason only a ready one goes in: staff's own words are
 * never sent.
 */
export async function receiptMessage(actorId: string, receiptId: string, address: string): Promise<ReadyMessage | null> {
  if (!(await paymentsActor(actorId)).ok) return null;
  const receipt = await readAtOnce((tx) =>
    tx.paymentSubmission.findUnique({
      where: { id: receiptId },
      select: {
        status: true,
        reviewedAt: true,
        reviewReason: true,
        messages: { select: toldMessageSelect },
        registrationId: true,
        registration: {
          select: {
            ...messageRegistrationSelect,
            payments: { select: { id: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
          },
        },
      },
    }),
  );
  if (!receipt) return null;
  const { registration, registrationId } = receipt;
  const kind = receiptMessageKind({
    status: receipt.status,
    newest: registration.payments[0]?.id === receiptId,
    paymentStatus: registration.paymentStatus,
  });
  // A decline always makes the link; without one the message would lead nowhere.
  if (!kind || (kind === "paymentDeclined" && !registration.paymentToken)) return null;
  return readyMessage({
    about: { registrationId, receiptId, kind },
    registration,
    address,
    reason: kind === "paymentDeclined" ? readyReason(receipt.reviewReason) : null,
    told: lastTold(receipt.messages, kind, receipt.reviewedAt),
  });
}

/** Who may send which message, checked again when it is remembered. */
const SENT_BY: Record<StudentMessageKind, (actorId: string) => Promise<Result<StaffUser>>> = {
  paymentApproved: paymentsActor,
  paymentDeclined: paymentsActor,
  notPaidYet: paymentsActor,
  noScholarship: scholarshipClaimActor,
  scholarshipDoesntCover: scholarshipClaimActor,
  enrolledOnHsu: enrollmentActor,
  registrationCancelled: cancelActor,
  scholarshipApproved: scholarshipsActor,
  scholarshipCovers: scholarshipsActor,
  scholarshipDeclined: scholarshipsActor,
  scholarshipDeclinedWithReceipt: scholarshipsActor,
};

/** Messages about one receipt; the others are about the registration. */
const ABOUT_RECEIPT: readonly StudentMessageKind[] = ["paymentApproved", "paymentDeclined"];

const UNKNOWN_MESSAGE = "This message could not be found.";
const REGISTRATION_CANCELLED = "This registration was cancelled.";

/**
 * Remembers that this person copied the message or opened it in their email app. Also when somebody
 * changed the review meanwhile: they may be about to send it, and the others should know.
 */
export async function recordStudentMessage(
  actorId: string,
  { registrationId, receiptId, kind }: Omit<MessageAbout, "kind"> & { kind: string },
  now = new Date(),
): Promise<Result<{ studentId: string }>> {
  if (!isMessageKind(kind)) return fail(UNKNOWN_MESSAGE);
  const actor = await SENT_BY[kind](actorId);
  if (!actor.ok) return actor;

  if (kind === "registrationCancelled") return recordCancelledMessage(actor.value.id, registrationId);

  return db.$transaction(async (tx) => {
    // With the lock, a cancel at the same moment either takes this row along or comes first.
    if (!(await lockRegistration(tx, registrationId))) return fail(REGISTRATION_CANCELLED);
    if (ABOUT_RECEIPT.includes(kind) !== (receiptId !== null)) return fail(UNKNOWN_MESSAGE);
    if (receiptId && !(await tx.paymentSubmission.count({ where: { id: receiptId, registrationId } }))) return fail(UNKNOWN_MESSAGE);
    const { studentId } = await tx.registration.findUniqueOrThrow({ where: { id: registrationId }, select: { studentId: true } });
    await auditedChangeIn(
      tx,
      { staffUserId: actor.value.id, action: "registration.studentMessage", entityType: "Registration", entityId: registrationId },
      async () => {
        await tx.studentMessage.create({ data: { registrationId, receiptId, kind, staffUserId: actor.value.id, createdAt: now } });
        return {
          before: { studentId },
          after: { studentId, message: kind, ...(receiptId && { paymentId: receiptId }) },
          result: undefined,
        };
      },
    );
    return ok({ studentId });
  });
}

/**
 * The message about a cancelled registration has no registration to be kept with: it is only a line in
 * the student's change history, where `cancelledMessage` finds it again.
 */
async function recordCancelledMessage(staffUserId: string, registrationId: string): Promise<Result<{ studentId: string }>> {
  return db.$transaction(async (tx) => {
    const cancelled = await staffCancelled(tx, registrationId);
    if (!cancelled || !(await tx.student.count({ where: { id: cancelled.studentId } }))) return fail(UNKNOWN_MESSAGE);
    const { studentId } = cancelled;
    await auditedChangeIn(
      tx,
      { staffUserId, action: "registration.studentMessage", entityType: "Registration", entityId: registrationId },
      async () => ({ before: { studentId }, after: { studentId, message: "registrationCancelled" }, result: undefined }),
    );
    return ok({ studentId });
  });
}
