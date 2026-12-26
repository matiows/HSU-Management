import { expect, test } from "@playwright/test";
import { createTestStaff, expectNoSidewaysScroll, signInAndWait, testTag } from "./helpers";
import { addReceipt, createRegistration, createTermAndCourse, paymentDb as db, removePaymentData } from "./payment-helpers";

/**
 * Slice 7 tickets 01 and 03: "Approve & next" and "Decline & next" go through every waiting receipt,
 * so these run alone, with any other waiting receipt out of the way (put back afterwards).
 */

const MINUTE = 60 * 1000;

let tag: string;
let others: string[];

test.beforeEach(async () => {
  tag = testTag();
  others = (await db.paymentSubmission.findMany({ where: { status: "PENDING" }, select: { id: true } })).map((p) => p.id);
  await db.paymentSubmission.updateMany({ where: { id: { in: others } }, data: { status: "DECLINED" } });
});

test.afterEach(async () => {
  await db.paymentSubmission.updateMany({ where: { id: { in: others } }, data: { status: "PENDING" } });
  await removePaymentData(tag);
});

for (const [size, viewport] of [
  ["desktop", { width: 1280, height: 800 }],
  ["360px", { width: 360, height: 740 }],
] as const) {
  test(`Approve & next goes from the oldest to the last one (${size})`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(viewport);
    const place = await createTermAndCourse(tag);
    const add = async (name: string, minutes: number) =>
      addReceipt(tag, (await createRegistration(tag, place, { name })).registration, {
        createdAt: new Date(Date.now() - minutes * MINUTE),
      });
    await add("Third", 10);
    await add("First", 30);
    const second = await add("Second", 20);
    await add("Fourth", 5);

    const staff = await createTestStaff("ASSISTANT");
    await signInAndWait(page, staff);
    await page.goto("/payments");
    await expect(page.getByRole("link", { name: "To review 4" })).toBeVisible();
    await page.getByTestId("receipt-row").first().getByRole("link").click();

    const title = page.getByRole("heading", { level: 1 });
    const next = page.getByRole("button", { name: "Approve & next" });
    await expect(title).toHaveText(`Receipt from First ${tag}`);
    // Someone else reviews the second one meanwhile: it is passed over.
    await db.paymentSubmission.update({
      where: { id: second.id },
      data: { status: "APPROVED", reviewedById: staff.id, reviewedAt: new Date() },
    });
    for (const name of ["Third", "Fourth"]) {
      await next.click();
      await expect(title).toHaveText(`Receipt from ${name} ${tag}`);
      await expect(page.getByTestId("form-success")).toHaveText("Receipt approved. This is the next one.");
      await expect(page.getByTestId("form-success")).toBeInViewport();
      await expect(page).toHaveURL(/\/payments\/receipts\/\w+$/);
      await expect(page.getByTestId("receipt-status")).toHaveText("To review");
      await expectNoSidewaysScroll(page);
    }

    await next.click();
    await expect(page).toHaveURL("/payments");
    await expect(page.getByTestId("form-success")).toHaveText("All receipts are reviewed.");
    await expect(page.getByRole("link", { name: "To review 0" })).toBeVisible();
    await expect(page.getByTestId("receipt-list")).toContainText("No receipts to review.");
    await expectNoSidewaysScroll(page);

    // A reload doesn't repeat the message.
    await page.reload();
    await expect(page.getByTestId("receipt-list")).toContainText("No receipts to review.");
    await expect(page.getByTestId("form-success")).toHaveCount(0);
  });
}

for (const [size, viewport] of [
  ["desktop", { width: 1280, height: 800 }],
  ["360px", { width: 360, height: 740 }],
] as const) {
  test(`Decline & next goes on like Approve & next, and the message waits in Reviewed (${size})`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(viewport);
    const place = await createTermAndCourse(tag);
    const add = async (name: string, minutes: number) =>
      addReceipt(tag, (await createRegistration(tag, place, { name })).registration, {
        createdAt: new Date(Date.now() - minutes * MINUTE),
      });
    const first = await add("First", 30);
    await add("Second", 20);

    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto(`/payments/receipts/${first.id}`);
    const title = page.getByRole("heading", { level: 1 });
    const dialog = page.getByRole("dialog", { name: "Decline this receipt?" });
    const declineNext = async (reason: string) => {
      await page.getByRole("button", { name: "Decline & next" }).click();
      await expect(dialog.getByRole("radio", { checked: true })).toHaveCount(0); // each receipt gets its own reason
      await dialog.getByRole("radio", { name: reason }).check();
      await dialog.getByRole("button", { name: "Decline & next" }).click();
    };
    await declineNext("The receipt can't be read clearly.");
    await expect(title).toHaveText(`Receipt from Second ${tag}`);
    await expect(page.getByTestId("form-success")).toHaveText("Receipt declined. This is the next one.");
    await expect(page.getByTestId("form-success")).toBeInViewport();
    await expect(page).toHaveURL(/\/payments\/receipts\/\w+$/);
    await expectNoSidewaysScroll(page);

    await declineNext("The payment hasn't reached our account.");
    await expect(page).toHaveURL("/payments");
    await expect(page.getByTestId("form-success")).toHaveText("All receipts are reviewed.");

    // Nothing lost: the first one still has its message to send.
    await page.getByRole("link", { name: "Reviewed" }).click();
    const row = page.getByTestId("receipt-row").filter({ hasText: `First ${tag}` });
    await expect(row).toContainText("Reason: The receipt can't be read clearly.");
    await expect(row).toContainText("Not told yet");
    await row.getByRole("link").click();
    await expect(page.getByTestId("student-message-box").getByRole("textbox")).toHaveValue(/ደረሰኙ በግልጽ አይነበብም።/);
  });
}

test("Reviewed: newest first, 50 per page", async ({ page }) => {
  test.setTimeout(60_000);
  const staff = await createTestStaff("ADMIN");
  const { registration } = await createRegistration(tag, await createTermAndCourse(tag));
  // In the future, so they come before receipts that other tests left.
  const start = Date.now() + 24 * 60 * MINUTE;
  await db.storedFile.createMany({
    data: [...Array(51).keys()].map((n) => ({
      id: `${tag}-${n}`,
      kind: "PAYMENT_RECEIPT" as const,
      bucket: "hsu-files",
      path: `HSU/e2e/${tag}/${n}.jpg`,
      fileName: `${n}.jpg`,
      originalName: `${n}.jpg`,
      mimeType: "image/jpeg",
      sizeBytes: 1,
      studentId: registration.studentId,
    })),
  });
  await db.paymentSubmission.createMany({
    data: [...Array(51).keys()].map((n) => ({
      id: `${tag}-${n}`,
      registrationId: registration.id,
      receiptFileId: `${tag}-${n}`,
      amountExpected: 1600,
      status: "APPROVED" as const,
      reviewedById: staff.id,
      reviewedAt: new Date(start + n * MINUTE),
    })),
  });

  await signInAndWait(page, staff);
  await page.goto("/payments/reviewed");
  const rows = page.getByTestId("receipt-row");
  await expect(rows).toHaveCount(50);
  await expect(rows.first().getByRole("link")).toHaveAttribute("href", `/payments/receipts/${tag}-50`);
  await expect(rows.last().getByRole("link")).toHaveAttribute("href", `/payments/receipts/${tag}-1`);
  await expect(page.getByTestId("page-info")).toContainText(/^Showing 1–50 of \d+/);
  await page.getByRole("navigation", { name: "Pagination" }).getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL("/payments/reviewed?page=2");
  await expect(rows.first().getByRole("link")).toHaveAttribute("href", `/payments/receipts/${tag}-0`);
});
