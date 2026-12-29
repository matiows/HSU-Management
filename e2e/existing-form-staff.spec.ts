import { expect, test } from "@playwright/test";
import { addPastRegistration, createExistingStudent, existingDb as db } from "./existing-helpers";
import {
  createTestCourses,
  createTestStaff,
  createTestTerm,
  expectBeside,
  expectMessageType,
  expectNoSidewaysScroll,
  removeTestData,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";

/** Slice 6 ticket 06: staff side of the Existing form (feedback on history, scholarship claim flag). */

const CLAIM = "Says they have a scholarship, but none is on file";
const HINT = "This only removes the reminder. It doesn't change the registration or message the student.";

let tag: string;

test.beforeEach(() => {
  tag = testTag();
});

test.afterEach(async () => {
  await removeTestData(tag);
});

/**
 * A student who passed course A, then registered for course B on the Existing form with
 * feedback about A and "I already have a scholarship" (rows written as the form writes them;
 * the terms stay closed so no shared open-term state changes).
 */
async function setup(paymentStatus: "PENDING_REVIEW" | "AWAITING_SCHOLARSHIP" = "AWAITING_SCHOLARSHIP") {
  const [courseA, courseB] = await createTestCourses([
    { tag: `${tag}A`, nameEn: `Staff A ${tag}` },
    { tag: `${tag}B`, nameEn: `Staff B ${tag}` },
  ]);
  const student = await createExistingStudent(tag);
  const past = await addPastRegistration(tag, student.id, courseA.id, "PASSED");
  const termLabel = testTermLabel(tag);
  const term = await createTestTerm(termLabel, [courseB.id]);
  const termCourse = await db.termCourse.findUniqueOrThrow({
    where: { termId_courseId: { termId: term.id, courseId: courseB.id } },
  });
  const registration = await db.registration.create({
    data: {
      studentId: student.id,
      termId: term.id,
      termCourseId: termCourse.id,
      choice: "NEXT_COURSE",
      feeAmount: 1600,
      amountDue: 1600,
      paymentStatus,
      claimsSponsorship: true,
      feedbackAnswers: { aboutRegistrationId: past.id, rating: 4, comment: `Loved it ${tag}` },
    },
  });
  await db.staffFlag.create({ data: { type: "SPONSORSHIP_CLAIM_MISMATCH", registrationId: registration.id } });
  return { student, courseA, courseB, termLabel };
}

test.describe("student page: Existing-form feedback and scholarship claim", () => {
  test("Admin sees feedback on the history row and marks the scholarship claim as checked with a note", async ({ page }) => {
    test.setTimeout(60_000);
    // Without a receipt there is "Send payment link" instead (payment-page.spec.ts).
    const { student, termLabel } = await setup("PENDING_REVIEW");
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await page.goto(`/students/${student.id}`);

    // Feedback sits on the row it is about (course A), naming the registration it came with.
    // Rows are found by course code: the feedback text on row A names course B.
    const aboutRow = page.getByTestId("history-row").filter({ hasText: `E2E-${tag}A` });
    const feedback = aboutRow.getByTestId("history-feedback");
    await expect(feedback).toContainText("4/5");
    await expect(feedback).toContainText(`Loved it ${tag}`);
    await expect(feedback).toContainText(`Staff B ${tag}`);
    await expect(feedback).toContainText(termLabel);
    const claimRow = page.getByTestId("history-row").filter({ hasText: `E2E-${tag}B` });
    await expect(claimRow.getByTestId("history-feedback")).toHaveCount(0);

    // The flag shows on the page and on its history row.
    await expect(page.getByTestId("scholarship-claim-list")).toBeVisible();
    const flag = page.getByTestId("scholarship-claim-flag");
    await expect(flag).toHaveCount(1);
    await expect(flag).toContainText(CLAIM);
    await expect(flag).toContainText(`Staff B ${tag}`);
    await expect(claimRow.getByTestId("history-scholarship-claim")).toContainText(CLAIM);
    await expectNoSidewaysScroll(page);

    // A warning box: what the student said, course and term, receipt and hold.
    await expectMessageType(flag, "warning");
    await expect(flag).toContainText(termLabel);
    await expect(flag).toContainText("Receipt uploaded, waiting for review");
    await expect(flag).toContainText("Not on hold: they paid");

    const form = page.getByTestId("mark-checked-form");
    const button = form.getByRole("button", { name: "Mark as checked" });
    await expect(button).toBeVisible();
    await expectBeside(form.getByTestId("mark-checked-hint"), button);
    // Beside it is "Give scholarship" (scholarship-give.spec.ts), so the hint says which button it is about.
    await expect(form.getByTestId("mark-checked-hint")).toHaveText(`Mark as checked: ${HINT}`);

    // The note opens only from "Add a note".
    await expect(form.getByLabel("Note (optional)")).toHaveCount(0);
    await form.getByRole("button", { name: "Add a note" }).click();
    await expect(form.getByLabel("Note (optional)")).toBeFocused();
    await expect(form.getByRole("button", { name: "Add a note" })).toHaveCount(0);
    await form.getByLabel("Note (optional)").fill("Grant confirmed");

    await button.click();
    const dialog = page.getByRole("dialog", { name: "Mark this scholarship claim as checked?" });
    await expect(dialog).toContainText(CLAIM);
    await expect(dialog).toContainText(HINT);
    await dialog.getByRole("button", { name: "Mark as checked" }).click();

    const done = page.getByTestId("flags-message").getByTestId("form-success");
    await expect(done).toHaveText("Scholarship claim marked as checked.");
    await expect(done).toBeInViewport();
    await expect(page.getByTestId("scholarship-claim-list")).toHaveCount(0);
    await expect(claimRow.getByTestId("history-scholarship-claim")).toHaveCount(0);
    // The change-history panel keeps the entries it opened with; a reload shows the new one.
    await page.reload();
    await expect(page.getByTestId("change-history")).toContainText("Marked a scholarship claim as checked");
    await expect(page.getByTestId("scholarship-claim-list")).toHaveCount(0);
    const saved = await db.staffFlag.findFirstOrThrow({ where: { registration: { studentId: student.id } } });
    expect(saved).toMatchObject({ resolved: true, note: "Resolved: Grant confirmed" });
    // Feedback stays.
    await expect(aboutRow.getByTestId("history-feedback")).toContainText("4/5");
  });

  for (const role of ["TEACHER", "ASSISTANT"] as const) {
    test(`${role} sees the feedback and the warning but no Mark as checked button`, async ({ page }) => {
      const { student } = await setup();
      await signInAndWait(page, await createTestStaff(role));
      await page.goto(`/students/${student.id}`);

      await expect(
        page.getByTestId("history-row").filter({ hasText: `E2E-${tag}A` }).getByTestId("history-feedback"),
      ).toContainText(`Loved it ${tag}`);
      const flag = page.getByTestId("scholarship-claim-flag");
      await expect(flag).toContainText(CLAIM);
      await expectMessageType(flag, "warning");
      await expect(flag).toContainText("On hold until they pay or a scholarship is found");
      await expect(page.getByTestId("mark-checked-form")).toHaveCount(0);
      await expect(page.getByTestId("scholarship-claim-list").getByRole("button")).toHaveCount(0);
      await expectNoSidewaysScroll(page);
    });
  }
});
