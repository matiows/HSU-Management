"use server";

import { revalidatePath } from "next/cache";
import { NO_ACCESS } from "@/lib/auth-messages";
import { REGISTRATION_CANCELLED } from "@/lib/payments";
import { canAccess } from "@/lib/permissions";
import { undoScholarship, type UndoScholarshipInput } from "@/lib/scholarship-undo";
import { undoneText, undoSeenFromBrowser } from "@/lib/scholarship-undo-rules";
import { requireStaff } from "@/lib/staff-session";

/** Takes back the scholarship for one course, on what the popup said. `onApplication`: pressed on the application's page. */
export async function undoScholarshipAction(
  registrationId: string,
  { reason, seen }: UndoScholarshipInput,
  onApplication: boolean,
): Promise<{ error?: string; message?: string }> {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "scholarshipReview")) return { error: NO_ACCESS };
  const result = await undoScholarship(staff.id, String(registrationId), { reason: String(reason), seen: undoSeenFromBrowser(seen) });
  // Also when refused: things aren't as the page showed them. A cancelled registration takes its application
  // along, and nothing is left to show there: that page stays as it is, with the reason.
  if (result.ok || !onApplication || result.error !== REGISTRATION_CANCELLED) {
    for (const section of ["/students", "/payments", "/enrollment", "/scholarships"]) revalidatePath(section, "layout");
  }
  return result.ok ? { message: undoneText(result.value.courseNameEn) } : { error: result.error };
}
