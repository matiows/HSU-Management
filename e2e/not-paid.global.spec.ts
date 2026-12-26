import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createTestStaff, expectNoSidewaysScroll, signInAndWait, testTag } from "./helpers";
import { addDeclinedReceipt, createRegistration, createTermAndCourse, newPaymentToken, paymentDb as db, removePaymentData } from "./payment-helpers";

/** Slice 7 ticket 05: "Not paid" alone in the list, so that its count, order and pages can be checked. */

const MINUTE = 60 * 1000;

let tag: string;
let others: { id: string; paymentStatus: "DECLINED" | "NOT_SUBMITTED" }[];

test.beforeEach(async () => {
  tag = testTag();
  others = (await db.registration.findMany({
    where: { paymentStatus: { in: ["DECLINED", "NOT_SUBMITTED"] } },
    select: { id: true, paymentStatus: true },
  })) as typeof others;
  await db.registration.updateMany({ where: { id: { in: others.map(({ id }) => id) } }, data: { paymentStatus: "AWAITING_SCHOLARSHIP" } });
});

test.afterEach(async () => {
  for (const status of ["DECLINED", "NOT_SUBMITTED"] as const) {
    const ids = others.filter(({ paymentStatus }) => paymentStatus === status).map(({ id }) => id);
    await db.registration.updateMany({ where: { id: { in: ids } }, data: { paymentStatus: status } });
  }
  await removePaymentData(tag);
});

test("nobody, then 51: the count is everybody, the longest wait first, 50 on a page", async ({ page }) => {
  test.setTimeout(60_000);
  const admin = await createTestStaff("ADMIN");
  await signInAndWait(page, admin);
  await page.goto("/payments/not-paid");
  const tab = (count: number) => page.getByRole("link", { name: `Not paid ${count}`, exact: true });
  await expect(tab(0)).toBeVisible();
  await expect(page.getByText("Nobody has to pay at the moment.")).toBeVisible();

  const place = await createTermAndCourse(tag);
  const start = Date.now() - 24 * 60 * MINUTE;
  const people = [...Array(50).keys()].map((n) => ({ n, studentId: randomUUID(), id: randomUUID() }));
  await db.student.createMany({
    data: people.map(({ n, studentId }) => ({ id: studentId, firstName: `Student ${n + 1}`, lastName: tag, source: "NEW_FORM" as const })),
  });
  // Registered in the opposite order, so the list can't get by on that.
  await db.registration.createMany({
    data: people.map(({ n, id, studentId }) => ({
      id,
      studentId,
      termId: place.term.id,
      termCourseId: place.termCourse.id,
      choice: "NEW_STUDENT" as const,
      feeAmount: 1600,
      amountDue: 1600,
      paymentStatus: "NOT_SUBMITTED" as const,
      paymentToken: newPaymentToken(),
      createdAt: new Date(start - n * MINUTE),
    })),
  });
  await db.auditEntry.createMany({
    data: people.map(({ n, id }) => ({
      staffUserId: admin.id,
      action: "registration.sendPaymentLink",
      entityType: "Registration",
      entityId: id,
      createdAt: new Date(start + n * MINUTE),
    })),
  });
  const last = await createRegistration(tag, place, { name: "Last" });
  await addDeclinedReceipt(tag, last.registration, admin.id);

  await page.reload();
  await expect(tab(51)).toBeVisible();
  const names = page.getByTestId("not-paid-name");
  await expect(names).toHaveText(people.map(({ n }) => `Student ${n + 1} ${tag}`));
  await expect(page.getByTestId("page-info")).toContainText("Showing 1–50 of 51");
  await page.setViewportSize({ width: 360, height: 740 });
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: "Next", exact: true }).click();
  await expect(names).toHaveText([`Last ${tag}`]);
  await expect(page).toHaveURL("/payments/not-paid?page=2");

  // A message opens on the same page of the list.
  await page.getByRole("link", { name: /Send payment link/ }).click();
  await expect(page.getByTestId("student-message-box")).toBeVisible();
  await expect(names).toHaveText([`Last ${tag}`]);
});
