import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createTestStaff, expectNoSidewaysScroll, signInAndWait, testTag } from "./helpers";
import { createTermAndCourse, paymentDb as db, removePaymentData } from "./payment-helpers";

/** Slice 8 ticket 04: "Covered automatically" alone in the list, so that its count, order and pages can be checked. */

const MINUTE = 60 * 1000;

let tag: string;
let others: string[];

test.beforeEach(async () => {
  tag = testTag();
  others = (await db.registration.findMany({ where: { paymentStatus: "COVERED_BY_SCHOLARSHIP" }, select: { id: true } })).map(({ id }) => id);
  await db.registration.updateMany({ where: { id: { in: others } }, data: { paymentStatus: "AWAITING_SCHOLARSHIP" } });
});

test.afterEach(async () => {
  await db.registration.updateMany({ where: { id: { in: others } }, data: { paymentStatus: "COVERED_BY_SCHOLARSHIP" } });
  await removePaymentData(tag);
});

test("nobody, then 51: the count is who wasn't told, they come first on all pages, 50 on a page", async ({ page, context }) => {
  test.setTimeout(60_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const admin = await createTestStaff("ADMIN");
  await signInAndWait(page, admin);
  await page.goto("/scholarships/covered");
  const tab = (count: number) => page.getByRole("link", { name: `Covered automatically ${count}`, exact: true });
  await expect(tab(0)).toBeVisible();
  await expect(page.getByText("No courses covered automatically at the moment.")).toBeVisible();

  const place = await createTermAndCourse(tag);
  // Number 1 is the newest. It was told already, so it comes last of all.
  const people = [...Array(51).keys()].map((n) => ({ n: n + 1, studentId: randomUUID(), id: randomUUID() }));
  await db.student.createMany({
    data: people.map(({ n, studentId }) => ({ id: studentId, firstName: `Student ${n}`, lastName: tag, source: "NEW_FORM" as const })),
  });
  await db.registration.createMany({
    data: people.map(({ id, studentId }) => ({
      id,
      studentId,
      termId: place.term.id,
      termCourseId: place.termCourse.id,
      choice: "NEXT_COURSE" as const,
      feeAmount: 1600,
      amountDue: 0,
      scholarshipPercent: 100,
      paymentStatus: "COVERED_BY_SCHOLARSHIP" as const,
      claimsSponsorship: true,
    })),
  });
  await db.scholarshipGrant.createMany({
    data: people.map(({ n, id, studentId }) => ({
      studentId,
      courseId: place.course.id,
      percent: 100,
      registrationId: id,
      createdAt: new Date(Date.now() - (10 + n) * MINUTE),
    })),
  });
  await db.studentMessage.create({ data: { registrationId: people[0].id, staffUserId: admin.id, kind: "scholarshipCovers" } });

  await page.reload();
  await expect(tab(50)).toBeVisible();
  const names = page.getByTestId("covered-name");
  await expect(names).toHaveText(people.slice(1).map(({ n }) => `Student ${n} ${tag}`));
  await expect(page.getByTestId("page-info")).toContainText("Showing 1–50 of 51");
  await page.setViewportSize({ width: 360, height: 740 });
  await expectNoSidewaysScroll(page);
  // The three tabs still fit beside each other.
  const tabs = await page.getByRole("navigation", { name: "Scholarship review" }).getByRole("link").all();
  const tops = await Promise.all(tabs.map(async (link) => Math.round((await link.boundingBox())!.y)));
  expect(tops).toEqual([tops[0], tops[0], tops[0]]);
  await page.getByRole("link", { name: "Next", exact: true }).click();
  await expect(names).toHaveText([`Student 1 ${tag}`]);
  await expect(page).toHaveURL("/scholarships/covered?page=2");

  // A message opens on the same page of the list.
  await page.getByRole("link", { name: /Open message/ }).click();
  await expect(page.getByTestId("student-message-box")).toBeVisible();
  await expect(names).toHaveText([`Student 1 ${tag}`]);

  // One is told: the tab counts one less at once, and the others wait on.
  await page.goto("/scholarships/covered");
  await page.getByRole("link", { name: `Open message: Student 2 ${tag}`, exact: true }).click();
  await page.getByRole("button", { name: "Copy message" }).click();
  await expect(tab(49)).toBeVisible();
  await expect(names.first()).toHaveText(`Student 2 ${tag}`);
  await page.getByRole("link", { name: `Close message: Student 2 ${tag}`, exact: true }).click();
  await expect(names.first()).toHaveText(`Student 3 ${tag}`);
});
