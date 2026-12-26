import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  createTestStaff,
  expectNoSidewaysScroll,
  expectTapArea,
  openSidebar,
  signInAndWait,
  testTag,
} from "./helpers";
import {
  addDeclinedReceipt,
  addReceipt,
  addSentPaymentLink,
  createRegistration,
  createTermAndCourse,
  paymentDb as db,
  removePaymentData,
  type TestTerm,
} from "./payment-helpers";

/**
 * Slice 7 ticket 05: the tab "Not paid" in Payment review and its messages. Cancelling is in
 * `cancel-registration.spec.ts`; the order over pages, which needs the list alone, in
 * `not-paid.global.spec.ts`.
 */

const SAMPLE_JPG = join(__dirname, "../tests/fixtures/sample.jpg");
const HOUR = 60 * 60 * 1000;
const PATH = "/payments/not-paid";
const NOT_READABLE = { am: "ደረሰኙ በግልጽ አይነበብም።", en: "The receipt can't be read clearly." };

let tag: string;
let place: TestTerm;

test.beforeEach(async () => {
  tag = testTag();
  place = await createTermAndCourse(tag);
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

const rows = (page: Page) => page.getByTestId("not-paid-row").filter({ hasText: tag });
const row = (page: Page, name: string) => rows(page).filter({ hasText: `${name} ${tag}` });
const box = (page: Page) => page.getByTestId("student-message-box");
const field = (page: Page) => box(page).getByRole("textbox", { name: "Message" });
const tab = (page: Page, name: RegExp) => page.getByRole("navigation", { name: "Payment review" }).getByRole("link", { name });
const ago = (hours: number) => new Date(Date.now() - hours * HOUR - 60_000);
const register = (name: string, options: Parameters<typeof createRegistration>[2] = {}) =>
  createRegistration(tag, place, { name, choice: "NEXT_COURSE", source: "CSV_IMPORT", ...options });
const linkOf = async (id: string) =>
  `http://127.0.0.1:3210/register/payment/${(await db.registration.findUniqueOrThrow({ where: { id } })).paymentToken}`;

test("who still has to pay, oldest first, with how long, HSU, the result and the last message", async ({ page, isMobile }) => {
  const admin = await createTestStaff("ADMIN");
  const third = await register("Third");
  await addDeclinedReceipt(tag, third.registration, admin.id, { at: ago(5) });
  const first = await register("First");
  await addSentPaymentLink(first.registration, admin.id, ago(80));
  const second = await register("Second", { result: "PASSED" });
  await addDeclinedReceipt(tag, second.registration, admin.id, { at: ago(30) });
  await db.registration.update({ where: { id: first.registration.id }, data: { enrolledOnHsuAt: new Date(), enrolledOnHsuById: admin.id } });
  await db.studentMessage.create({
    data: { registrationId: first.registration.id, staffUserId: admin.id, kind: "noScholarship", createdAt: new Date("2026-12-03T09:00:00Z") },
  });
  // Not in the list: nobody asked them to pay, or there is nothing to pay any more.
  await register("Claims", { paymentStatus: "AWAITING_SCHOLARSHIP" });
  await register("Never", { paymentStatus: "NOT_SUBMITTED" });
  await register("Paid", { paymentStatus: "APPROVED" });
  await addReceipt(tag, (await register("Sent")).registration);

  await signInAndWait(page, await createTestStaff("ASSISTANT"));
  const nav = await openSidebar(page);
  await nav.getByRole("link", { name: "Payment review" }).click();
  await expect(tab(page, /^Not paid \d+$/)).toBeVisible();
  await tab(page, /^Not paid/).click();
  await expect(page).toHaveURL(PATH);
  await expect(tab(page, /^Not paid/)).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("navigation", { name: "Payment review" }).getByRole("link")).toHaveText([/^To review \d+$/, /^Not paid \d+$/, "Reviewed"]);

  await expect(rows(page).getByTestId("not-paid-name")).toHaveText([`First ${tag}`, `Second ${tag}`, `Third ${tag}`]);
  await expect(rows(page).getByTestId("not-paid-payment")).toHaveText(["Not paid", "Receipt declined", "Receipt declined"]);
  await expect(rows(page).getByTestId("not-paid-waiting")).toHaveText(["Waiting 3 days", "Waiting 1 day", "Waiting 5 hours"]);
  await expect(rows(page).getByTestId("not-paid-told")).toHaveText([`Message: 3 Dec by ${admin.name}`, "Not told yet", "Not told yet"]);
  await expect(row(page, "First")).toContainText(place.course.nameEn);
  await expect(row(page, "First")).toContainText(place.term.label);
  await expect(row(page, "First")).toContainText("Enrolled on HSU");
  for (const name of ["Second", "Third"]) await expect(row(page, name)).not.toContainText("Enrolled on HSU");
  // A finished course stays until it is paid, and can't be cancelled.
  await expect(row(page, "Second")).toContainText("Course finished: Passed");
  await expect(row(page, "Second").getByRole("button", { name: /Cancel registration/ })).toHaveCount(0);
  await expect(row(page, "Second").getByRole("link", { name: /Send payment link/ })).toBeVisible();
  for (const name of ["First", "Third"]) {
    await expect(row(page, name)).not.toContainText("Course finished");
    await expect(row(page, name).getByRole("button", { name: /Cancel registration/ })).toBeVisible();
  }
  if (isMobile) {
    await expectTapArea(rows(page).getByRole("button"));
    await expectTapArea(rows(page).getByRole("link", { name: /Send payment link/ }));
  }
  await expectNoSidewaysScroll(page);

  await row(page, "First").getByRole("link", { name: `First ${tag}`, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: `First ${tag}` })).toBeVisible();
});

test("“Send payment link”: message 3 after the link, told once it is copied, for an Assistant too", async ({ page, context, browserName }) => {
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { registration, studentName } = await register("Payer");
  await addSentPaymentLink(registration, (await createTestStaff("ADMIN")).id, ago(50));
  const assistant = await createTestStaff("ASSISTANT");
  await signInAndWait(page, assistant);
  await page.goto(PATH);
  await row(page, "Payer").getByRole("link", { name: /Send payment link/ }).click();
  await expect(page).toHaveURL(`${PATH}?message=${registration.id}`);
  await expect(row(page, "Payer").getByTestId("student-message-box")).toBeInViewport();
  const link = await linkOf(registration.id);
  await expect(field(page)).toHaveValue(
    `ሰላም ${studentName}፣ ለ${place.course.nameAm} (${place.term.label}) ተመዝግበዋል፣ ክፍያዎ ግን ገና አልደረሰንም። 1,600 ብር ከፍለው የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ ${link}`,
  );
  await box(page).getByRole("button", { name: "English" }).click();
  await expect(field(page)).toHaveValue(
    `Hello ${studentName}, you're registered for ${place.course.nameEn} (${place.term.label}), but we haven't received your payment yet. Pay 1,600 birr and upload a receipt screenshot with this link: ${link}`,
  );
  await expect(page.getByTestId("message-told")).toHaveText("Not told yet");
  await box(page).getByRole("button", { name: "Copy message" }).click();
  await expect(box(page).getByRole("button", { name: "Copied" })).toBeVisible();
  await expect(page.getByTestId("message-told")).toHaveText(new RegExp(`^Message: \\d+ \\w+ by ${assistant.name}$`));
  await expect(row(page, "Payer").getByTestId("not-paid-told")).toHaveText(new RegExp(`^Message: \\d+ \\w+ by ${assistant.name}$`));
  await expectNoSidewaysScroll(page);

  await page.reload();
  await expect(field(page)).toHaveValue(/^ሰላም /);
  await row(page, "Payer").getByRole("link", { name: /Close message/ }).click();
  await expect(box(page)).toHaveCount(0);
  await expect(page).toHaveURL(PATH);
});

test("“Send payment link” after a decline: message 2, with a ready reason, never with own words", async ({ page }) => {
  const admin = await createTestStaff("ADMIN");
  const ready = await register("Ready");
  await addDeclinedReceipt(tag, ready.registration, admin.id, { at: ago(3) });
  const own = await register("Own");
  await addDeclinedReceipt(tag, own.registration, admin.id, { at: ago(2), ownWords: "Zebra-Quilt: looks edited." });
  await signInAndWait(page, admin);
  await page.goto(PATH);
  await row(page, "Ready").getByRole("link", { name: /Send payment link/ }).click();
  await expect(field(page)).toHaveValue(
    `ሰላም ${ready.studentName}፣ ለ${place.course.nameAm} (${place.term.label}) የላኩት የክፍያ ደረሰኝ ተቀባይነት አላገኘም። ምክንያት፦ ${NOT_READABLE.am} አዲስ የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ ${await linkOf(ready.registration.id)}`,
  );
  await box(page).getByRole("button", { name: "English" }).click();
  await expect(field(page)).toHaveValue(new RegExp(`wasn't accepted\\. Reason: ${NOT_READABLE.en}`));

  // Another row: its own message, one open at a time.
  await row(page, "Own").getByRole("link", { name: /Send payment link/ }).click();
  await expect(row(page, "Own").getByTestId("student-message-box")).toBeVisible();
  await expect(box(page)).toHaveCount(1);
  for (const language of ["Amharic", "English"]) {
    await box(page).getByRole("button", { name: language }).click();
    expect(await field(page).inputValue()).toContain("/register/payment/");
    expect(await field(page).inputValue()).not.toMatch(/Reason|ምክንያት|Zebra/);
  }
  expect(await page.content()).not.toContain("Zebra-Quilt");
});

test("a new receipt takes them off the list, a decline puts them back, an approval takes them off for good", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const admin = await createTestStaff("ADMIN");
  const { registration, student } = await register("Payer");
  await addSentPaymentLink(registration, admin.id, ago(50));
  await signInAndWait(page, admin);
  await page.goto(PATH);
  await expect(row(page, "Payer").getByTestId("not-paid-waiting")).toHaveText("Waiting 2 days");

  const send = async () => {
    const theirs = await (await browser.newContext()).newPage();
    await theirs.goto(await linkOf(registration.id));
    await theirs.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
    await expect(theirs.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
    await theirs.getByTestId("send-receipt").click();
    await expect(theirs.getByTestId("payment-form")).toHaveCount(0);
    await theirs.context().close();
  };
  const openLastReceipt = async () => {
    const receipt = await db.paymentSubmission.findFirstOrThrow({ where: { registrationId: registration.id, status: "PENDING" } });
    await page.goto(`/payments/receipts/${receipt.id}`);
  };
  await send();
  await page.reload();
  await expect(tab(page, /^Not paid/)).toBeVisible();
  await expect(row(page, "Payer")).toHaveCount(0);

  await openLastReceipt();
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  const popup = page.getByRole("dialog", { name: "Decline this receipt?" });
  await popup.getByRole("radio", { name: NOT_READABLE.en }).check();
  await popup.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(page.getByTestId("receipt-status")).toHaveText("Declined");
  await page.goto(PATH);
  await expect(row(page, "Payer").getByTestId("not-paid-waiting")).toHaveText(/^Waiting (less than 1 minute|\d minutes?)$/);
  await expect(row(page, "Payer").getByTestId("not-paid-payment")).toHaveText("Receipt declined");

  await send();
  await openLastReceipt();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByTestId("receipt-status")).toHaveText("Approved");
  await page.goto(PATH);
  await expect(tab(page, /^Not paid/)).toBeVisible();
  await expect(row(page, "Payer")).toHaveCount(0);
  await page.goto(`/students/${student.id}`);
  await expect(page.getByTestId("history-payment")).toContainText("Paid");
});

test("Teachers have no access to it", async ({ page }) => {
  await signInAndWait(page, await createTestStaff("TEACHER"));
  await page.goto(PATH);
  await expect(page.getByRole("heading", { name: "You don't have access to this page" })).toBeVisible();
  await expect(page.getByTestId("not-paid-row")).toHaveCount(0);
});

test("nothing is cut off at 360, 768, 1024 and 1280px", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "sets its own widths");
  test.setTimeout(90_000);
  const admin = await createTestStaff("ADMIN", { name: `Weyzero Alemnesh Gebremariam ${tag}` });
  const long = await register("Gebremedhin-Woldegabriel Haileselassie");
  await db.student.update({
    where: { id: long.student.id },
    data: { email: `gebremedhin.woldegabriel.haileselassie.${tag}@very-long-domain-name.example.com`.toLowerCase() },
  });
  await addDeclinedReceipt(tag, long.registration, admin.id, { at: ago(24 * 40) });
  await db.registration.update({
    where: { id: long.registration.id },
    data: { enrolledOnHsuAt: new Date(), enrolledOnHsuById: admin.id, result: "FAILED" },
  });
  await db.studentMessage.create({
    data: { registrationId: long.registration.id, staffUserId: admin.id, kind: "paymentDeclined", receiptId: (await db.paymentSubmission.findFirstOrThrow({ where: { registrationId: long.registration.id } })).id },
  });
  await signInAndWait(page, admin);
  await page.goto(`${PATH}?message=${long.registration.id}`);
  for (const width of [360, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(row(page, "Haileselassie")).toBeVisible();
    await expect(box(page)).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await cutOff(row(page, "Haileselassie")), `at ${width}px`).toEqual([]);
  }
});

/** Everything inside that leaves the screen or is cut by its own box. */
function cutOff(root: ReturnType<typeof row>) {
  return root.evaluate((element) =>
    [element, ...element.querySelectorAll<HTMLElement>("*")].flatMap((el) => {
      const area = el.getBoundingClientRect();
      if (!area.width || getComputedStyle(el).position === "absolute") return [];
      const name = `${el.tagName} "${(el.textContent ?? "").trim().slice(0, 40)}"`;
      if (area.right > window.innerWidth + 0.5) return [`${name} sticks out of the screen`];
      if (getComputedStyle(el).overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1) return [`${name} is cut off`];
      return [];
    }),
  );
}
