import type { CancelSeen } from "@/lib/cancel-rules";
import { cancelRegistration } from "@/lib/registration-cancel";
import type { ApplicationSeen } from "@/lib/scholarship-review-rules";
import { approveApplication, getApplication } from "@/lib/scholarships";
import { createStaff, db } from "./helpers";
import { existingForm, forms, load, nextNow, type FORMS, type Made, type Place, type Ticks } from "./registered-helpers";

/** Slice 8 ticket 01: applications, made through the real forms, and what an Admin does with them. */

export type Applied = Made & { applicationId: string };

/** The application a registration came with. */
export async function applicationOf(registrationId: string) {
  return (await db.scholarshipApplication.findFirstOrThrow({ where: { registrationId } })).id;
}

/** A student who ticked "Consider me for a scholarship", without a receipt unless asked for. */
export async function applied(place: Place, form: (typeof FORMS)[number] = "existing", ticks: Ticks = {}): Promise<Applied> {
  const made = await forms[form](place, { withReceipt: false, ...ticks, applied: true });
  return { ...made, applicationId: await applicationOf(made.registrationId) };
}

/** The same for a student who is on file already. */
export async function appliedToo(place: Place, studentId: string, courseId: string, ticks: Ticks = {}): Promise<Applied> {
  const made = await existingForm(place, { withReceipt: false, ...ticks, applied: true }, studentId, courseId);
  return { ...made, applicationId: await applicationOf(made.registrationId) };
}

/** What the page showed, read now. */
export async function pageSeen(actorId: string, applicationId: string): Promise<ApplicationSeen> {
  const page = await getApplication(actorId, applicationId);
  if (!page) throw new Error("no application page");
  return page.seen;
}

/** As the page sends it: read now unless given. */
export async function approve(actorId: string, applicationId: string, seen?: ApplicationSeen, now = nextNow()) {
  return approveApplication(actorId, applicationId, seen ?? (await pageSeen(actorId, applicationId)), now);
}

/** Approved by an Admin; throws when refused. */
export async function covered(made: Applied, actorId?: string) {
  const result = await approve(actorId ?? (await createStaff("ADMIN")).id, made.applicationId);
  if (!result.ok) throw new Error(result.error);
  return made;
}

export const grantsOf = (studentId: string) => db.scholarshipGrant.findMany({ where: { studentId }, orderBy: { createdAt: "asc" } });

export const statusOf = async (studentId: string) => (await db.student.findUniqueOrThrow({ where: { id: studentId } })).status;

/** What the cancel popup says, read now. */
export async function cancelSeen(registrationId: string): Promise<CancelSeen> {
  const registration = (await load(registrationId))!;
  return {
    termCourseId: registration.termCourseId,
    enrolled: registration.enrolledOnHsuAt !== null,
    declinedReceipts: registration.payments.filter(({ status }) => status === "DECLINED").length,
    moneyReceipts: registration.payments.filter(({ status }) => status !== "DECLINED").length,
    hasApplication: registration.scholarshipApplications.length > 0,
    covered: registration.paymentStatus === "COVERED_BY_SCHOLARSHIP",
  };
}

export async function staffCancel(actorId: string, registrationId: string, seen?: CancelSeen, deleteStudent = false) {
  return cancelRegistration(actorId, registrationId, { reason: "Moved away.", deleteStudent, seen: seen ?? (await cancelSeen(registrationId)) });
}
