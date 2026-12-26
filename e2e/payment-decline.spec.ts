import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { amStaffMessages } from "../src/i18n/am";
import { enStaffMessages } from "../src/i18n/en";
import {
  createTestStaff,
  expectBeside,
  expectFieldError,
  expectMessageType,
  expectNoSidewaysScroll,
  expectTapArea,
  signInAndWait,
  testTag,
} from "./helpers";
import {
  addReceipt,
  createRegistration,
  createTermAndCourse,
  createWaitingReceipt,
  paymentDb as db,
  removePaymentData,
} from "./payment-helpers";

/** Slice 7 ticket 03: declining a receipt, "Back to review", and telling the student. */

const SAMPLE_JPG = join(__dirname, "../tests/fixtures/sample.jpg");
const HOUR = 60 * 60 * 1000;
const LANGS = ["am", "en"] as const;
const FORMS = ["new", "existing"] as const;

/** Spelled out, so a wrong text in src/i18n fails. */
const TEXT = {
  am: {
    declined: "የላኩት ደረሰኝ ተቀባይነት አላገኘም።",
    pending: "ደረሰኝዎ ለግምገማ በመጠባበቅ ላይ ነው።",
    scholarship: "የስኮላርሺፕ ማመልከቻዎ ተቀብሏል።",
    upload: "ደረሰኝ ይጫኑ",
  },
  en: {
    declined: "The receipt you sent wasn't accepted.",
    pending: "Your receipt is pending review.",
    scholarship: "Your scholarship application was received.",
    upload: "Upload a receipt",
  },
};
const REASONS = {
  lessThanFee: {
    am: "የተከፈለው መጠን ከኮርሱ ክፍያ ያነሰ ነው። የቀረውን ከፍለው የዚያን ደረሰኝ ይጫኑ።",
    en: "The amount is less than the fee. Pay the rest and upload that receipt.",
  },
  unreadable: { am: "ደረሰኙ በግልጽ አይነበብም።", en: "The receipt can't be read clearly." },
  notAReceipt: { am: "የተጫነው ፋይል የክፍያ ደረሰኝ አይደለም።", en: "The file isn't a payment receipt." },
  notArrived: { am: "ክፍያው ወደ ሂሳባችን አልገባም።", en: "The payment hasn't reached our account." },
};
/** What staff might write for themselves. A student must never read it. */
const OWN_WORDS = "Zebra-Quilt: looks edited, ask the bank before we answer.";

let tag: string;

test.beforeEach(() => {
  tag = testTag();
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

const newToken = () => randomBytes(32).toString("base64url");
const row = (page: Page) => page.getByTestId("receipt-row").filter({ hasText: tag });
const lines = (page: Page) => page.getByTestId("thanks-status-line");
const status = (page: Page) => page.getByTestId("receipt-status");
const review = (page: Page) => page.getByTestId("receipt-review");
const box = (page: Page) => page.getByTestId("student-message-box");
const told = (page: Page) => page.getByTestId("message-told");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Decline this receipt?" });
const ownBox = (page: Page) => dialog(page).getByRole("textbox", { name: "Only staff see this" });
const openReceipt = (page: Page, id: string) => page.goto(`/payments/receipts/${id}`);

/** Decline with a ready reason (its English text) or own words. */
async function decline(page: Page, reason: { ready: string } | { own: string }, how = "Decline") {
  await button(page, how).click();
  if ("ready" in reason) await dialog(page).getByRole("radio", { name: reason.ready }).check();
  else {
    await dialog(page).getByRole("radio", { name: "Another reason" }).check();
    await ownBox(page).fill(reason.own);
  }
  await dialog(page).getByRole("button", { name: how, exact: true }).click();
}

/** A receipt that staff declined, as the site stores it. */
async function declinedReceipt(
  options: Parameters<typeof createWaitingReceipt>[1] & { reviewReason?: string; reviewMessage?: string } = {},
) {
  const { reviewReason, reviewMessage, ...rest } = options;
  const made = await createWaitingReceipt(tag, { ...rest, paymentStatus: "DECLINED", paymentToken: newToken() });
  const staff = await createTestStaff("ASSISTANT");
  await db.paymentSubmission.update({
    where: { id: made.payment.id },
    data: {
      status: "DECLINED",
      reviewedById: staff.id,
      reviewedAt: new Date(),
      reviewReason: reviewMessage ? null : (reviewReason ?? "unreadable"),
      reviewMessage: reviewMessage ?? null,
    },
  });
  return { ...made, staff, payPath: `/register/payment/${made.registration.paymentToken}` };
}

test.describe("Decline", () => {
  test("asks for a reason; the receipt is declined with it, and message 2 has it in each language", async ({ page }) => {
    test.setTimeout(90_000);
    const { student, studentName, registration, payment, term, course } = await createWaitingReceipt(tag);
    const staff = await createTestStaff("ASSISTANT");
    await signInAndWait(page, staff);
    await openReceipt(page, payment.id);
    const buttons = ["Approve", "Approve & next", "Decline", "Decline & next"].map((name) => button(page, name));
    for (const each of buttons) await expect(each).toBeEnabled();
    await expectTapArea(page.getByTestId("review-form").getByRole("button"));

    // The four ready reasons and own words; without one nothing is saved.
    await button(page, "Decline").click();
    const radios = dialog(page).getByRole("radio");
    await expect(radios).toHaveCount(5);
    for (const { en } of Object.values(REASONS)) await expect(dialog(page).getByRole("radio", { name: en })).toBeVisible();
    await expect(ownBox(page)).toHaveCount(0);
    await dialog(page).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(dialog(page).getByRole("alert")).toHaveText("Pick a reason.");
    await dialog(page).getByRole("radio", { name: "Another reason" }).check();
    await expect(dialog(page).getByRole("alert")).toHaveCount(0);
    await dialog(page).getByRole("button", { name: "Decline", exact: true }).click();
    await expectFieldError(ownBox(page), "Write the reason.");
    await expectNoSidewaysScroll(page);
    // Closed by mistake: nothing lost, nothing saved.
    await ownBox(page).fill("Half a thought");
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await button(page, "Decline").click();
    await expect(ownBox(page)).toHaveValue("Half a thought");
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    expect(await db.auditEntry.count({ where: { entityId: registration.id } })).toBe(0);
    expect(await db.paymentSubmission.findUnique({ where: { id: payment.id } })).toMatchObject({ status: "PENDING", reviewMessage: null });

    await decline(page, { ready: REASONS.unreadable.en });
    const done = page.getByTestId("receipt-message").getByTestId("form-success");
    await expect(done).toHaveText("Receipt declined.");
    await expect(done).toBeInViewport();
    await expect(dialog(page)).toHaveCount(0);
    await expect(status(page)).toHaveText("Declined");
    await expect(review(page)).toContainText(`Declined by ${staff.name}`);
    await expect(review(page)).toContainText(`Reason: ${REASONS.unreadable.en}`);
    await expect(page.getByTestId("review-form")).toHaveCount(0);

    const saved = await db.registration.findUniqueOrThrow({ where: { id: registration.id }, include: { payments: true, student: true } });
    expect(saved).toMatchObject({
      paymentStatus: "DECLINED",
      payments: [{ status: "DECLINED", reviewReason: "unreadable", reviewMessage: null }],
      student: { status: "PROSPECTIVE" },
    });

    // The message, word for word (the address is checked on a fresh load, as on the student page).
    await page.reload();
    const link = `http://127.0.0.1:3210/register/payment/${saved.paymentToken}`;
    const field = box(page).getByRole("textbox", { name: "Message" });
    await expect(field).toHaveValue(
      `ሰላም ${studentName}፣ ለ${course.nameAm} (${term.label}) የላኩት የክፍያ ደረሰኝ ተቀባይነት አላገኘም። ምክንያት፦ ${REASONS.unreadable.am} አዲስ የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ ${link}`,
    );
    await box(page).getByRole("button", { name: "English" }).click();
    await expect(field).toHaveValue(
      `Hello ${studentName}, the receipt you sent for ${course.nameEn} (${term.label}) wasn't accepted. Reason: ${REASONS.unreadable.en} Upload a new receipt screenshot with this link: ${link}`,
    );
    await expectNoSidewaysScroll(page);

    // One entry in the student's history, with the reason, and the course says it was declined.
    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("change-history-entry")).toHaveCount(1);
    await expect(page.getByTestId("change-history-entry")).toContainText("Declined a receipt");
    await expect(page.getByTestId("change-history-entry")).toContainText(`Reason: ${REASONS.unreadable.en}`);
    await expect(page.getByTestId("history-payment")).toContainText("Receipt declined");
  });

  test("own words: staff read them, the message box doesn't have them anywhere", async ({ page }) => {
    const { payment } = await createWaitingReceipt(tag);
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await openReceipt(page, payment.id);
    await decline(page, { own: OWN_WORDS });
    await expect(review(page)).toContainText(`Reason: ${OWN_WORDS}`);
    const field = box(page).getByRole("textbox", { name: "Message" });
    for (const [language, reason, start] of [
      ["Amharic", "ምክንያት", "ሰላም"],
      ["English", "Reason", "Hello"],
    ]) {
      await box(page).getByRole("button", { name: language }).click();
      await expect(field).toHaveValue(new RegExp(`^${start} `));
      expect(await field.inputValue()).not.toContain(reason);
      expect(await field.inputValue()).toContain("/register/payment/");
      const html = await box(page).evaluate((el) => el.outerHTML + [...el.querySelectorAll("textarea")].map((area) => area.value).join());
      for (const part of ["Zebra-Quilt", encodeURIComponent("Zebra-Quilt"), "looks edited"]) expect(html).not.toContain(part);
    }
    await page.goto("/payments/reviewed");
    await expect(row(page)).toContainText(`Reason: ${OWN_WORDS}`);
  });

  test("the site can't be reached: the popup stays, with what was typed", async ({ page }) => {
    const { payment } = await createWaitingReceipt(tag);
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await openReceipt(page, payment.id);
    let online = false;
    await page.route("**/payments/receipts/**", (route) =>
      route.request().method() === "POST" && !online ? route.abort() : route.continue(),
    );
    await decline(page, { own: OWN_WORDS });
    await expectFieldError(ownBox(page), "Nothing was saved. Check your connection and try again.");
    await expect(ownBox(page)).toHaveValue(OWN_WORDS);
    expect(await db.paymentSubmission.findUnique({ where: { id: payment.id } })).toMatchObject({ status: "PENDING" });
    online = true;
    await dialog(page).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(status(page)).toHaveText("Declined");
  });

  test("someone else reviewed it meanwhile: says who, and changes nothing", async ({ page, browser }) => {
    test.setTimeout(60_000);
    const { payment, registration } = await createWaitingReceipt(tag);
    const [first, second] = [await createTestStaff("ASSISTANT"), await createTestStaff("ADMIN")];
    const other = await (await browser.newContext()).newPage();
    await signInAndWait(page, first);
    await signInAndWait(other, second);
    await openReceipt(page, payment.id);
    await openReceipt(other, payment.id);
    await button(page, "Approve").click();
    await expect(page.getByTestId("receipt-message")).toContainText("Receipt approved.");

    await decline(other, { own: OWN_WORDS }, "Decline & next");
    const refused = other.getByTestId("receipt-message").getByTestId("form-error");
    await expect(refused).toContainText(`Already reviewed. Approved by ${first.name},`);
    await expect(refused).toContainText("Nothing was changed.");
    await expect(refused).toBeInViewport();
    await expect(dialog(other)).toHaveCount(0);
    await expect(status(other)).toHaveText("Approved");
    await expect(other.getByRole("main")).not.toContainText("Zebra-Quilt");
    expect(await db.registration.findUnique({ where: { id: registration.id } })).toMatchObject({ paymentStatus: "APPROVED", paymentToken: null });
    await other.context().close();
  });
});

test.describe("the student after a decline", () => {
  /**
   * Every body this page gets from the site, whatever kind it is: pages, page data, answers, scripts.
   * Fetched by the test and passed on, because a browser forgets a body once the page has moved on.
   * Not while uploading: Chrome lets a page that came this way send nothing to local Storage. Call
   * `stop()` and reload; answers to what the page then sends are read from the browser.
   */
  async function collectResponses(page: Page) {
    const all: { url: string; type: string; text: string }[] = [];
    page.on("response", async (response) => {
      if (response.request().method() === "GET") return;
      const text = await response.text().catch(() => "");
      all.push({ url: response.url(), type: response.headers()["content-type"] ?? "", text });
    });
    const start = () => page.route(/^http:\/\/127\.0\.0\.1:3210\//, async (route) => {
      const response = await route.fetch({ maxRedirects: 0 });
      const type = response.headers()["content-type"] ?? "";
      all.push({ url: route.request().url(), type, text: /font|image/.test(type) ? "" : await response.text() });
      await route.fulfill({ response });
    });
    await start();
    return { all, start, stop: () => page.unrouteAll({ behavior: "wait" }) };
  }

  test("the sentences looked for below are the real ones", () => {
    for (const [key, { am, en }] of Object.entries(REASONS)) {
      expect(amStaffMessages.declineReasons).toHaveProperty(key, am);
      expect(enStaffMessages.declineReasons).toHaveProperty(key, en);
    }
    expect(Object.keys(amStaffMessages.declineReasons)).toEqual(Object.keys(REASONS));
  });

  for (const form of FORMS) {
    for (const lang of LANGS) {
      test(`${form} form, ${lang}: both pages say so and take a new receipt, and no reason reaches the browser`, async ({ page }) => {
        test.setTimeout(120_000);
        const { registration, payPath, payment } = await declinedReceipt({ reviewMessage: OWN_WORDS, wantsScholarship: true });
        const thanksPath = `/register/${form}/thanks/${registration.editToken}`;
        // Once, so no page after this comes with a redirect: those aren't passed through the test.
        await page.goto(`${thanksPath}?lang=${lang}`);
        const { all, start, stop } = await collectResponses(page);

        for (const [reviewReason, reviewMessage] of [
          [null, OWN_WORDS],
          ["unreadable", null],
        ]) {
          await db.paymentSubmission.update({ where: { id: payment.id }, data: { reviewReason, reviewMessage } });
          await page.goto(thanksPath);
          await expect(lines(page)).toHaveText([TEXT[lang].declined, TEXT[lang].scholarship]);
          await expect(page.getByTestId("payment-page-link")).toHaveText(TEXT[lang].upload);
          await expectNoSidewaysScroll(page);
          await page.getByTestId("payment-page-link").click();
          await expect(page).toHaveURL(new RegExp(`${payPath}$`));
          await expect(lines(page)).toHaveText([TEXT[lang].declined]);
          await expect(page.getByTestId("payment-form")).toBeVisible();
          // Above the upload.
          const [said, upload] = [await lines(page).boundingBox(), await page.getByTestId("payment-form").boundingBox()];
          expect(said!.y).toBeLessThan(upload!.y);
          await expectNoSidewaysScroll(page);
          await page.reload();
          await expect(lines(page)).toHaveText([TEXT[lang].declined]);
        }

        // They send a new one: pending again, on both pages.
        await stop();
        await page.reload();
        await page.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
        await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
        await page.getByTestId("send-receipt").click();
        await expect(lines(page)).toHaveText([TEXT[lang].pending]);
        await start();
        await page.goto(thanksPath);
        await expect(page.getByTestId("payment-page-link")).toHaveCount(0);
        await expect(lines(page)).toHaveCount(1); // receipt and application in one sentence

        const pages = all.filter(({ url, type }) => /\/(thanks|payment)\//.test(url) && /html|x-component/.test(type));
        expect(pages.filter(({ type }) => type.includes("html")).length).toBeGreaterThanOrEqual(5);
        expect(pages.filter(({ type }) => type.includes("x-component")).length).toBeGreaterThanOrEqual(3); // two links, one upload
        for (const { text } of pages) expect(text.length).toBeGreaterThan(100);
        const scripts = all.filter(({ type }) => type.includes("javascript"));
        expect(scripts.length).toBeGreaterThan(3);
        // `next dev` sends whole source files as scripts, texts nobody uses included; a build doesn't.
        const dev = scripts.some(({ url }) => url.includes("/chunks/webpack.js"));
        const sentences = Object.values(REASONS).flatMap(({ am, en }) => [am, en]);
        const forbidden: string[] = [];
        for (const { url, type, text } of all) {
          const readable = text.replace(/\\?\\u0027|&#x27;|&#39;|\\+'/g, "'");
          const own = ["Zebra-Quilt", "looks edited"];
          const ours = ["reviewReason", "reviewMessage", ...sentences];
          const words = dev && type.includes("javascript") ? own : [...own, ...ours];
          forbidden.push(...words.filter((word) => readable.includes(word)).map((word) => `${word} in ${url}`));
        }
        expect(forbidden).toEqual([]);
      });
    }
  }

  test("takes one after registration closed and the edit link ended; staff see the earlier one with its reason and date", async ({ page }) => {
    test.setTimeout(90_000);
    const { registration, term, payment, payPath, staff, studentName } = await declinedReceipt({ reviewReason: "lessThanFee" });
    const yesterday = new Date(Date.now() - 24 * HOUR);
    await db.term.update({ where: { id: term.id }, data: { closesAt: yesterday } });
    await db.registration.update({ where: { id: registration.id }, data: { editTokenExpiresAt: yesterday } });
    for (const form of FORMS) {
      await page.goto(`/register/${form}/thanks/${registration.editToken}?lang=en`);
      await expect(lines(page)).toHaveText([TEXT.en.declined]);
      await expect(page.getByTestId("edit-response")).toHaveCount(0);
      await expect(page.getByTestId("payment-page-link")).toBeVisible();
    }
    await page.goto(`${payPath}?lang=en`);
    await page.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
    await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("send-receipt").click();
    await expect(lines(page)).toHaveText([TEXT.en.pending]);

    await signInAndWait(page, staff);
    await page.goto("/payments");
    await expect(row(page)).toHaveCount(1);
    await row(page).getByRole("link").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Receipt from ${studentName}`);
    await expect(status(page)).toHaveText("To review");
    const earlier = page.getByTestId("earlier-receipts");
    await expect(earlier.getByRole("listitem")).toHaveCount(1);
    await expect(earlier).toContainText(new RegExp(`Declined by ${staff.name}, \\d+ \\w+ \\d{4}, `));
    await expect(earlier).toContainText(`Reason: ${REASONS.lessThanFee.en}`);
    await expectNoSidewaysScroll(page);

    // The earlier one has no way back any more, and no message about it.
    await earlier.getByRole("link").click();
    await expect(page).toHaveURL(`/payments/receipts/${payment.id}`);
    await expect(button(page, "Back to review")).toHaveCount(0);
    await expect(box(page)).toHaveCount(0);
  });

  test("the Existing form's edit link: it doesn't ask for a receipt, and a tick is a normal claim", async ({ page }) => {
    const { registration, term } = await declinedReceipt({ choice: "NEXT_COURSE" });
    await db.term.update({ where: { id: term.id }, data: { opensAt: new Date(Date.now() - 24 * HOUR) } });
    await page.goto(`/register/existing/thanks/${registration.editToken}?lang=en`);
    await page.getByTestId("edit-response").click();
    await expect(page.getByTestId("edit-form")).toBeVisible();
    await expect(page.getByTestId("untick-receipt")).toHaveCount(0);
    await page.getByTestId("has-scholarship-checkbox").click();
    await page.getByTestId("has-scholarship-confirm-yes").click();
    await page.getByTestId("save-edit").click();
    await expect(page.getByTestId("edit-saved")).toBeVisible();
    await expect(lines(page)).toHaveText(["We'll check your scholarship."]);
    await expect(page.getByTestId("payment-page-link")).toHaveCount(0);
    expect(await db.registration.findUnique({ where: { id: registration.id }, include: { flags: true } })).toMatchObject({
      paymentStatus: "AWAITING_SCHOLARSHIP",
      claimsSponsorship: true,
      flags: [{ resolved: false }],
    });
  });
});

test.describe("telling the student", () => {
  test.beforeEach(async ({ context, browserName }) => {
    if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  });

  test("after Approve: message 1, not told until it is copied, then who and when, also in Reviewed", async ({ page }) => {
    test.setTimeout(90_000);
    const { payment, registration, studentName, student, course, term } = await createWaitingReceipt(tag);
    const staff = await createTestStaff("ASSISTANT");
    await signInAndWait(page, staff);
    await openReceipt(page, payment.id);
    await expect(box(page)).toHaveCount(0);
    await button(page, "Approve").click();
    await expect(told(page)).toHaveText("Not told yet");
    const field = box(page).getByRole("textbox", { name: "Message" });
    await expect(field).toHaveValue(`ሰላም ${studentName}፣ ለ${course.nameAm} (${term.label}) የከፈሉት ክፍያ ተረጋግጧል። እናመሰግናለን።`);
    await expect(box(page)).toContainText(student.email!);

    // Looking and editing isn't telling.
    await field.fill("Selam!");
    await page.goto("/payments/reviewed");
    await expect(row(page)).toContainText(`Approved by ${staff.name}`);
    await expect(row(page)).toContainText("Not told yet");
    await expect(row(page)).not.toContainText("Reason:");
    expect(await db.studentMessage.count({ where: { registrationId: registration.id } })).toBe(0);

    // Opened from there, it offers the same message.
    await row(page).getByRole("link").click();
    await box(page).getByRole("button", { name: "English" }).click();
    await expect(field).toHaveValue(`Hello ${studentName}, your payment for ${course.nameEn} (${term.label}) is confirmed. Thank you.`);
    await field.fill("Hello! We got it.");
    await box(page).getByRole("button", { name: "Copy message" }).click();
    await expect(told(page)).toHaveText(new RegExp(`^Message: \\d+ \\w{3} by ${staff.name}$`));
    // Remembering it doesn't touch what they wrote.
    await expect(field).toHaveValue("Hello! We got it.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Hello! We got it.");
    expect(await db.studentMessage.findMany({ where: { registrationId: registration.id } })).toMatchObject([
      { kind: "paymentApproved", receiptId: payment.id, staffUserId: staff.id },
    ]);
    await page.goto("/payments/reviewed");
    await expect(row(page)).toContainText(new RegExp(`Message: \\d+ \\w{3} by ${staff.name}`));
    await expect(row(page)).not.toContainText("Not told yet");
    await expectNoSidewaysScroll(page);
  });

  test("opening the email app counts too", async ({ page }) => {
    const { payment, registration, staff } = await declinedReceipt();
    await signInAndWait(page, staff);
    await openReceipt(page, payment.id);
    await expect(told(page)).toHaveText("Not told yet");
    const mail = box(page).getByRole("link", { name: "Open in email app" });
    await expect(mail).toHaveAttribute("href", /^mailto:/);
    // Keep the test's browser from handing it to an email app.
    await mail.evaluate((el) => el.addEventListener("click", (event) => event.preventDefault()));
    await mail.click();
    await expect(told(page)).toContainText(staff.name);
    expect(await db.studentMessage.findMany({ where: { registrationId: registration.id } })).toMatchObject([{ kind: "paymentDeclined" }]);
  });

  test("the site can't be reached: copying still works, and it says that nothing was noted", async ({ page }) => {
    const { payment, registration, staff } = await declinedReceipt();
    await signInAndWait(page, staff);
    await openReceipt(page, payment.id);
    await expect(told(page)).toHaveText("Not told yet");
    await page.route("**/payments/receipts/**", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
    await box(page).getByRole("button", { name: "Copy message" }).click();
    await expect(box(page).getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(registration.paymentToken!);
    await expect(box(page).getByRole("alert")).toHaveText(
      "You can send the message, but the site couldn't note that you did. Others still see “Not told yet”.",
    );
    await expect(told(page)).toHaveText("Not told yet");
  });

  test("a blocked clipboard isn't noted as told", async ({ page }) => {
    const { payment, registration, staff } = await declinedReceipt();
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("blocked")) } });
    });
    await signInAndWait(page, staff);
    await openReceipt(page, payment.id);
    await box(page).getByRole("button", { name: "Copy message" }).click();
    await expect(box(page).getByRole("alert")).toContainText("Your browser didn't allow copying.");
    await expect(told(page)).toHaveText("Not told yet");
    expect(await db.studentMessage.count({ where: { registrationId: registration.id } })).toBe(0);
  });
});

test.describe("Back to review", () => {
  test("after the student was told: the page says so, it waits again, and the student's pages say pending", async ({ page }) => {
    test.setTimeout(90_000);
    const { payment, registration, student, payPath, staff } = await declinedReceipt({ reviewMessage: OWN_WORDS });
    await db.studentMessage.create({
      data: { registrationId: registration.id, receiptId: payment.id, kind: "paymentDeclined", staffUserId: staff.id },
    });
    const admin = await createTestStaff("ADMIN");
    await signInAndWait(page, admin);
    await openReceipt(page, payment.id);
    const already = page.getByTestId("already-told");
    await expect(already).toHaveText(
      new RegExp(`^The student was already told on \\d+ \\w{3}, by ${staff.name}, that this receipt wasn't accepted\\.$`),
    );
    await expectMessageType(already, "warning");
    const back = button(page, "Back to review");
    await back.scrollIntoViewIfNeeded();
    await already.scrollIntoViewIfNeeded();
    await expectBeside(already, back);
    await expectTapArea(back);
    await back.click();
    const done = page.getByTestId("receipt-message").getByTestId("form-success");
    await expect(done).toHaveText("The receipt waits for review again.");
    await expect(done).toBeInViewport();
    await expect(status(page)).toHaveText("To review");
    await expect(button(page, "Approve")).toBeEnabled();
    await expect(page.getByRole("main")).not.toContainText("Zebra-Quilt");
    await expect(box(page)).toHaveCount(0);
    // Whoever reviews it next should know as well.
    await expect(already).toBeVisible();
    await expectNoSidewaysScroll(page);

    await page.goto("/payments");
    await expect(row(page)).toHaveCount(1);
    await page.goto("/payments/reviewed");
    await expect(row(page)).toHaveCount(0);
    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("change-history-entry").first()).toContainText("Put a receipt back to review");
    await expect(page.getByTestId("change-history-entry").first()).toContainText(admin.name);

    for (const lang of LANGS) {
      await page.goto(`${payPath}?lang=${lang}`);
      await expect(lines(page)).toHaveText([TEXT[lang].pending]);
      await expect(page.getByTestId("payment-form")).toHaveCount(0);
      for (const form of FORMS) {
        await page.goto(`/register/${form}/thanks/${registration.editToken}?lang=${lang}`);
        await expect(lines(page)).toHaveText([TEXT[lang].pending]);
      }
    }
  });

  test("nobody told the student: no word about it", async ({ page }) => {
    const { payment, staff } = await declinedReceipt();
    await signInAndWait(page, staff);
    await openReceipt(page, payment.id);
    await expect(button(page, "Back to review")).toBeVisible();
    await expect(page.getByTestId("already-told")).toHaveCount(0);
    await button(page, "Back to review").click();
    await expect(status(page)).toHaveText("To review");
    await expect(page.getByTestId("already-told")).toHaveCount(0);
  });

  test("the student sent a new receipt since the page was opened: refused, and the button is gone", async ({ page }) => {
    const { payment, registration, staff } = await declinedReceipt();
    await signInAndWait(page, staff);
    await openReceipt(page, payment.id);
    await expect(button(page, "Back to review")).toBeVisible();
    await addReceipt(tag, registration);
    await db.registration.update({ where: { id: registration.id }, data: { paymentStatus: "PENDING_REVIEW" } });
    await button(page, "Back to review").click();
    const refused = page.getByTestId("receipt-message").getByTestId("form-error");
    await expect(refused).toHaveText("The student already sent a new receipt. Nothing was changed.");
    await expect(refused).toBeInViewport();
    await expect(button(page, "Back to review")).toHaveCount(0);
    await expect(status(page)).toHaveText("Declined");
    expect(await db.paymentSubmission.count({ where: { registrationId: registration.id, status: "PENDING" } })).toBe(1);
  });
});

test.describe("a scholarship that is still open", () => {
  const line = (page: Page) => page.getByTestId("open-scholarship");

  test("applied, not decided yet; also after a decline, beside the message", async ({ page }) => {
    const { payment, registration, student, course } = await createWaitingReceipt(tag, { wantsScholarship: true });
    await db.scholarshipApplication.create({
      data: { studentId: student.id, registrationId: registration.id, answers: {}, courses: { create: { courseId: course.id } } },
    });
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await openReceipt(page, payment.id);
    await expect(line(page)).toHaveText("Scholarship: applied, not decided yet");
    await expectMessageType(line(page), "info");
    await decline(page, { ready: REASONS.notArrived.en });
    await expect(status(page)).toHaveText("Declined");
    await expect(line(page)).toBeVisible();
    const [said, message] = [await line(page).boundingBox(), await box(page).boundingBox()];
    expect(said!.y).toBeLessThan(message!.y);
    await db.scholarshipApplication.updateMany({ where: { registrationId: registration.id }, data: { status: "DECLINED" } });
    await page.reload();
    await expect(status(page)).toHaveText("Declined");
    await expect(line(page)).toHaveCount(0);
  });

  test("says they have one, until it is checked; nothing for others", async ({ page }) => {
    const { payment, registration } = await createWaitingReceipt(tag, { claimsSponsorship: true, choice: "NEXT_COURSE" });
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await openReceipt(page, payment.id);
    await expect(line(page)).toHaveText("Scholarship: says they have one, not checked yet");
    await db.staffFlag.updateMany({ where: { registrationId: registration.id }, data: { resolved: true } });
    await page.reload();
    await expect(status(page)).toHaveText("To review");
    await expect(line(page)).toHaveCount(0);
  });
});

test("nothing is cut off at 360, 768, 1024 and 1280px", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "sets its own widths");
  test.setTimeout(120_000);
  const staff = await createTestStaff("ADMIN", { name: `Weyzero Alemnesh Gebremariam ${tag}` });
  const place = await createTermAndCourse(tag);
  const longWords = `The amount on this slip and the amount in the bank differ, and ${"Woldegebrielhaileselassie".repeat(3)} is not the name we know. ${"Asked the bank on Monday; they answer in two days. ".repeat(6)}`.trim();
  const { student, registration } = await createRegistration(tag, place, {
    name: "Gebremedhin-Woldegabriel Haileselassie",
    paymentToken: newToken(),
    wantsScholarship: true,
    paymentStatus: "PENDING_REVIEW",
  });
  await db.student.update({
    where: { id: student.id },
    data: { email: `gebremedhin.woldegabriel.haileselassie.${tag}@very-long-domain-name.example.com`.toLowerCase() },
  });
  await db.scholarshipApplication.create({ data: { studentId: student.id, registrationId: registration.id, answers: {} } });
  const declineIt = { status: "DECLINED", reviewedById: staff.id, reviewedAt: new Date() } as const;
  for (const [hours, reason] of [
    [48, { reviewMessage: longWords }],
    [24, { reviewReason: "lessThanFee" }],
  ] as const) {
    const earlier = await addReceipt(tag, registration, { createdAt: new Date(Date.now() - hours * HOUR) });
    await db.paymentSubmission.update({ where: { id: earlier.id }, data: { ...declineIt, ...reason } });
  }
  const last = await addReceipt(tag, registration);
  await signInAndWait(page, staff);

  const check = async (path: string, testId: string) => {
    await page.goto(path);
    for (const width of [360, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.getByTestId(testId)).toBeVisible();
      await expectNoSidewaysScroll(page);
      const cut = await page.getByTestId(testId).evaluate((root) =>
        [root, ...root.querySelectorAll<HTMLElement>("*")].flatMap((el) => {
          const area = el.getBoundingClientRect();
          if (!area.width || getComputedStyle(el).position === "absolute") return [];
          const name = `${el.tagName} "${(el.textContent ?? "").trim().slice(0, 40)}"`;
          if (area.right > window.innerWidth + 0.5) return [`${name} sticks out of the screen`];
          if (getComputedStyle(el).overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1) return [`${name} is cut off`];
          return [];
        }),
      );
      expect(cut, `${path} at ${width}px`).toEqual([]);
    }
  };

  // Waiting, with the dialog open and own words typed.
  await check(`/payments/receipts/${last.id}`, "receipt-page");
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await button(page, "Decline & next").click();
    await dialog(page).getByRole("radio", { name: "Another reason" }).check();
    await ownBox(page).fill(longWords);
    const area = (await dialog(page).boundingBox())!;
    expect(area.x).toBeGreaterThanOrEqual(0);
    expect(area.x + area.width).toBeLessThanOrEqual(width);
    expect(area.height).toBeLessThanOrEqual(740);
    await dialog(page).getByRole("button", { name: "Decline & next", exact: true }).scrollIntoViewIfNeeded();
    await expect(dialog(page).getByRole("button", { name: "Decline & next", exact: true })).toBeInViewport();
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
  }

  // Declined with own words and told.
  await db.paymentSubmission.update({ where: { id: last.id }, data: { ...declineIt, reviewMessage: longWords } });
  await db.registration.update({ where: { id: registration.id }, data: { paymentStatus: "DECLINED" } });
  await db.studentMessage.create({
    data: { registrationId: registration.id, receiptId: last.id, kind: "paymentDeclined", staffUserId: staff.id },
  });
  await check(`/payments/receipts/${last.id}`, "receipt-page");
  await check("/payments/reviewed", "receipt-list");
  await check(`/register/payment/${registration.paymentToken}?lang=am`, "payment-page");
  await check(`/register/new/thanks/${registration.editToken}?lang=am`, "thanks-status-block");
});
