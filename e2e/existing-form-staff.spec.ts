import { expect, test } from "@playwright/test";
import { addPastRegistration, createExistingStudent, existingDb as db } from "./existing-helpers";
import {
  createTestCourses,
  createTestStaff,
  createTestTerm,
  expectNoSidewaysScroll,
  removeTestData,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";

/** Slice 6 ticket 06: staff side of the Existing form (feedback on history, scholarship claim flag). */

const CLAIM = "Claims a scholarship: none on file";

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
async function setup() {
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
      paymentStatus: "AWAITING_SCHOLARSHIP",
      claimsSponsorship: true,
      feedbackAnswers: { aboutRegistrationId: past.id, rating: 4, comment: `Loved it ${tag}` },
    },
  });
  await db.staffFlag.create({ data: { type: "SPONSORSHIP_CLAIM_MISMATCH", registrationId: registration.id } });
  return { student, courseA, courseB, termLabel };
}

test.describe("student page: Existing-form feedback and scholarship claim", () => {
  test("Admin sees feedback on the history row and resolves the scholarship claim with a note", async ({ page }) => {
    test.setTimeout(60_000);
    const { student, termLabel } = await setup();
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

    const resolve = page.getByTestId("resolve-scholarship-claim-form");
    await resolve.getByLabel("Resolve note (optional)").fill("Grant confirmed");
    await resolve.getByRole("button", { name: "Resolve" }).click();
    await page
      .getByRole("dialog", { name: "Resolve this scholarship claim?" })
      .getByRole("button", { name: "Resolve" })
      .click();

    await expect(page.getByTestId("scholarship-claim-list")).toHaveCount(0);
    await expect(claimRow.getByTestId("history-scholarship-claim")).toHaveCount(0);
    // The change-history panel keeps the entries it opened with; a reload shows the new one.
    await page.reload();
    await expect(page.getByTestId("change-history")).toContainText("Resolved a scholarship claim");
    await expect(page.getByTestId("scholarship-claim-list")).toHaveCount(0);
    const saved = await db.staffFlag.findFirstOrThrow({ where: { registration: { studentId: student.id } } });
    expect(saved).toMatchObject({ resolved: true, note: "Resolved: Grant confirmed" });
    // Feedback stays.
    await expect(aboutRow.getByTestId("history-feedback")).toContainText("4/5");
  });

  for (const role of ["TEACHER", "ASSISTANT"] as const) {
    test(`${role} sees the feedback and the flag but no Resolve control`, async ({ page }) => {
      const { student } = await setup();
      await signInAndWait(page, await createTestStaff(role));
      await page.goto(`/students/${student.id}`);

      await expect(
        page.getByTestId("history-row").filter({ hasText: `E2E-${tag}A` }).getByTestId("history-feedback"),
      ).toContainText(`Loved it ${tag}`);
      await expect(page.getByTestId("scholarship-claim-flag")).toContainText(CLAIM);
      await expect(page.getByTestId("resolve-scholarship-claim-form")).toHaveCount(0);
      await expect(page.getByTestId("scholarship-claim-list").getByRole("button", { name: "Resolve" })).toHaveCount(0);
      await expectNoSidewaysScroll(page);
    });
  }
});
