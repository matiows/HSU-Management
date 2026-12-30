import type { Prisma } from "@prisma/client";
import { scholarshipClaimActor } from "@/lib/admin-actor";
import { auditedChangeIn } from "@/lib/audit";
import { db, readAtOnce } from "@/lib/db";
import { COVERED_BY_NOW, isPastCourse } from "@/lib/payment-rules";
import { lockRegistration, newEditToken } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import { lastTold, type ReadyMessage, type StudentMessageKind } from "@/lib/student-message-rules";
import { messageRegistrationSelect, readyMessage, toldMessageSelect } from "@/lib/student-messages";

// The payment link staff send to a student (Slice 7): making it, and the message it goes in.
// What the student sees behind it is in `payment-page.ts`.

/** The two texts of message 4. */
const LINK_MESSAGES: readonly StudentMessageKind[] = ["noScholarship", "scholarshipDoesntCover"];

const PAYMENT_LINK_ONLY = "Only Admins and Super Admins can send a payment link.";
const CLAIM_NOT_FOUND = "That scholarship claim flag was not found.";
const NOT_WAITING = "This registration isn't waiting for a payment link any more. Nothing was changed.";

/**
 * The secret in the registration's payment link: made the first time it is needed, then always the
 * same. null for past courses, which are never paid here. Lock the registration first
 * (`lockRegistration`), or two people could each make one. Never put it in the audit history.
 */
export async function ensurePaymentToken(tx: Prisma.TransactionClient, registrationId: string): Promise<string | null> {
  const { choice, paymentToken } = await tx.registration.findUniqueOrThrow({
    where: { id: registrationId },
    select: { choice: true, paymentToken: true },
  });
  if (isPastCourse(choice)) return null;
  if (paymentToken) return paymentToken;
  const made = newEditToken();
  await tx.registration.update({ where: { id: registrationId }, data: { paymentToken: made } });
  return made;
}

/**
 * An Admin found no scholarship for a claim without a receipt: the registration waits for payment
 * from now on, its payment link exists, and the claim is answered. Doing it again, also at the same
 * moment, changes nothing. The message is made by `paymentLinkMessage`.
 */
export async function sendPaymentLink(
  actorId: string,
  flagId: string,
  now = new Date(),
): Promise<Result<{ studentId: string; registrationId: string }>> {
  const actor = await scholarshipClaimActor(actorId);
  if (!actor.ok) return fail(PAYMENT_LINK_ONLY);

  const flag = await readAtOnce((tx) =>
    tx.staffFlag.findUnique({
      where: { id: flagId },
      select: { type: true, registrationId: true, registration: { select: { studentId: true } } },
    }),
  );
  if (flag?.type !== "SPONSORSHIP_CLAIM_MISMATCH") return fail(CLAIM_NOT_FOUND);
  const { registrationId } = flag;
  const { studentId } = flag.registration;

  return db.$transaction(async (tx) => {
    const locked = await lockRegistration(tx, registrationId);
    if (!locked) return fail(CLAIM_NOT_FOUND);
    const { paymentStatus } = locked;
    if (paymentStatus === "COVERED_BY_SCHOLARSHIP") return fail(COVERED_BY_NOW);
    if (paymentStatus !== "AWAITING_SCHOLARSHIP" && paymentStatus !== "NOT_SUBMITTED") return fail(NOT_WAITING);
    if (!(await ensurePaymentToken(tx, registrationId))) return fail(NOT_WAITING);

    const openClaims = { registrationId, type: "SPONSORSHIP_CLAIM_MISMATCH", resolved: false } as const;
    const claimOpen = (await tx.staffFlag.count({ where: openClaims })) > 0;
    if (paymentStatus === "AWAITING_SCHOLARSHIP" || claimOpen) {
      await auditedChangeIn(
        tx,
        {
          staffUserId: actor.value.id,
          action: "registration.sendPaymentLink",
          entityType: "Registration",
          entityId: registrationId,
        },
        async () => {
          await tx.registration.update({ where: { id: registrationId }, data: { paymentStatus: "NOT_SUBMITTED" } });
          await tx.staffFlag.updateMany({
            where: openClaims,
            data: { resolved: true, resolvedById: actor.value.id, resolvedAt: now },
          });
          return {
            before: { studentId, paymentStatus, claimOpen },
            after: { studentId, paymentStatus: "NOT_SUBMITTED", claimOpen: false },
            result: undefined,
          };
        },
      );
    }
    return ok({ studentId, registrationId });
  });
}

/**
 * Message 4 for a registration whose payment link was sent and that still waits for payment: no scholarship
 * was found, or the one they have or had doesn't cover this course. null otherwise, and for staff who can't
 * send links. `address` is the site's (`siteAddress()`).
 */
export async function paymentLinkMessage(
  actorId: string,
  registrationId: string,
  address: string,
): Promise<ReadyMessage | null> {
  if (!(await scholarshipClaimActor(actorId)).ok) return null;
  const registration = await readAtOnce((tx) =>
    tx.registration.findUnique({
      where: { id: registrationId },
      select: {
        ...messageRegistrationSelect,
        messages: { select: toldMessageSelect },
        student: {
          select: {
            ...messageRegistrationSelect.student.select,
            // One that an Admin took back was never given: as if none was found.
            _count: { select: { grants: { where: { undoneAt: null } } } },
          },
        },
      },
    }),
  );
  // A declined receipt has its own message (`receiptMessage`).
  if (!registration?.paymentToken || registration.paymentStatus !== "NOT_SUBMITTED") return null;
  const kind = registration.student._count.grants > 0 ? "scholarshipDoesntCover" : "noScholarship";
  return readyMessage({
    about: { registrationId, receiptId: null, kind },
    registration,
    address,
    told: lastTold(registration.messages, LINK_MESSAGES),
  });
}
