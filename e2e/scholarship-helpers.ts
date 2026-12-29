import { expect, type Page } from "@playwright/test";
import { createTestStaff, signInAndWait } from "./helpers";
import { addApplication, addReceipt, createRegistration, type TestTerm } from "./payment-helpers";

/** Slice 8: applications and the Admins who decide about them. */

type Options = NonNullable<Parameters<typeof createRegistration>[2]> & { appliedAt?: Date; needReason?: string };

/** A student who applied, and nothing else unless asked for. */
export async function applyFor(tag: string, place: TestTerm, name = "Applicant", { appliedAt, needReason, ...registration }: Options = {}) {
  const made = await createRegistration(tag, place, { name, paymentStatus: "AWAITING_SCHOLARSHIP", wantsScholarship: true, ...registration });
  const application = await addApplication(made.registration, place.course.id, { needReason, createdAt: appliedAt });
  return { ...made, application, path: `/scholarships/applications/${application.id}` };
}

/** The same with a receipt that waits. */
export async function applyWithReceiptFor(tag: string, place: TestTerm, name?: string, options: Options = {}) {
  const made = await applyFor(tag, place, name, { ...options, paymentStatus: "PENDING_REVIEW" });
  return { ...made, receipt: await addReceipt(tag, made.registration) };
}

export async function signInAs(page: Page, role: Parameters<typeof createTestStaff>[0] = "ADMIN") {
  const staff = await createTestStaff(role);
  await signInAndWait(page, staff);
  return staff;
}

export const decisionButton = (page: Page, name: "Approve" | "Decline" | "Back to review") => page.getByRole("button", { name, exact: true });
export const decisionMessage = (page: Page) => page.getByTestId("application-message");
export const declinePopup = (page: Page) => page.getByRole("dialog", { name: "Decline this application?" });

/** Declines the application on the open page. */
export async function declineHere(page: Page) {
  await decisionButton(page, "Decline").click();
  await declinePopup(page).getByRole("button", { name: "Decline", exact: true }).click();
  await expect(decisionMessage(page)).toContainText("Application declined.");
}

async function elsewhere(page: Page, path: string, decide: (other: Page) => Promise<void>) {
  const other = await page.context().browser()!.newPage({ baseURL: "http://127.0.0.1:3210" });
  await signInAs(other);
  await other.goto(path);
  await decide(other);
  await other.close();
}

/** As an Admin decides, from another browser. */
export const approveElsewhere = (page: Page, path: string) =>
  elsewhere(page, path, async (other) => {
    await decisionButton(other, "Approve").click();
    await expect(decisionMessage(other)).toContainText("Application approved.");
  });
export const declineElsewhere = (page: Page, path: string) => elsewhere(page, path, declineHere);
export const backElsewhere = (page: Page, path: string) =>
  elsewhere(page, path, async (other) => {
    await decisionButton(other, "Back to review").click();
    await expect(decisionMessage(other)).toContainText("The application waits for review again.");
  });
