import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { ensureSupportContacts } from "./existing-helpers";
import {
  createTestStaff,
  expectAtTop,
  expectBeside,
  expectContactsOnceAtBottom,
  expectMessageType,
  expectNoSidewaysScroll,
  expectReceiptReplaceAndRemove,
  scrollToEnd,
  signInAndWait,
  testTag,
} from "./helpers";
import {
  addReceipt,
  createRegistration,
  createTermAndCourse,
  paymentDb as db,
  removePaymentData,
} from "./payment-helpers";
import { am } from "../src/i18n/am";
import { en } from "../src/i18n/en";

/** Slice 7 ticket 02: the student's payment page, and sending its link from a scholarship claim. */

const SAMPLE_JPG = join(__dirname, "../tests/fixtures/sample.jpg");
const LANGS = ["am", "en"] as const;
const COPY = { am, en };
/** Spelled out, so a wrong text in src/i18n fails. */
const TEXT = {
  am: {
    heading: "የኮርስ ክፍያ",
    send: "ደረሰኙን ይላኩ",
    pending: "ደረሰኝዎ ለግምገማ በመጠባበቅ ላይ ነው።",
    paid: "ክፍያዎ ተረጋግጧል። እናመሰግናለን።",
    unpaid: "ክፍያዎ ገና አልደረሰንም።",
    upload: "ደረሰኝ ይጫኑ",
    amount: /1,600/,
  },
  en: {
    heading: "Course payment",
    send: "Send receipt",
    pending: "Your receipt is pending review.",
    paid: "Your payment is confirmed. Thank you.",
    unpaid: "We haven't received your payment yet.",
    upload: "Upload a receipt",
    amount: /1,600/,
  },
};

let tag: string;

test.beforeEach(() => {
  tag = testTag();
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

const newToken = () => randomBytes(32).toString("base64url");

/** A registration whose payment link was sent. */
async function linkSent(options: Parameters<typeof createRegistration>[2] = {}) {
  const place = await createTermAndCourse(tag);
  const paymentToken = newToken();
  const made = await createRegistration(tag, place, { paymentStatus: "NOT_SUBMITTED", ...options, paymentToken });
  return { ...place, ...made, paymentToken, path: `/register/payment/${paymentToken}` };
}

const status = (page: Page) => page.getByTestId("thanks-status-line");
const form = (page: Page) => page.getByTestId("payment-form");
const sendButton = (page: Page) => page.getByTestId("send-receipt");

async function uploadReceipt(page: Page) {
  await page.getByTestId("receipt-input").setInputFiles(SAMPLE_JPG);
  await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
}

test.describe("the payment page", () => {
  for (const lang of LANGS) {
    test(`${lang}: shows what is due, takes the receipt, and then says it is pending`, async ({ page }) => {
      test.setTimeout(90_000);
      await ensureSupportContacts();
      const { registration, student, studentName, course, term, path } = await linkSent();
      const bank = await db.bankAccount.create({
        data: { bankName: `Bank ${tag}`, accountName: "St. Philip College", accountNumber: "1000 2233 4455" },
      });
      await page.goto(lang === "am" ? path : `${path}?lang=en`);

      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(TEXT[lang].heading);
      const summary = page.getByTestId("payment-summary");
      await expect(summary).toContainText(studentName);
      await expect(summary).toContainText(term.label);
      await expect(summary).toContainText(lang === "am" ? course.nameAm : course.nameEn);
      await expect(page.getByTestId("fee-display")).toContainText(TEXT[lang].amount);
      await expect(page.getByTestId("payment-note")).toBeVisible();
      await expect(page.getByTestId(`bank-${bank.id}`)).toContainText("1000 2233 4455");
      await expectContactsOnceAtBottom(page);
      // Whoever has the link sees no more about the student than that.
      const html = await page.content();
      expect(html).not.toContain(student.email);
      expect(html).not.toContain(student.phone);

      // Nothing is sent without a receipt.
      await sendButton(page).click();
      await expect(form(page)).toContainText(COPY[lang].existingForm.errors.receiptRequired);
      await expectReceiptReplaceAndRemove(page, COPY[lang].newForm.courseStep);

      await uploadReceipt(page);
      await scrollToEnd(page);
      await expect(sendButton(page)).toHaveText(TEXT[lang].send);
      await sendButton(page).click();
      await expect(status(page)).toHaveText(TEXT[lang].pending);
      await expect(form(page)).toHaveCount(0);
      await expect(page.getByTestId("receipt-input")).toHaveCount(0);
      await expectAtTop(page);
      await expectNoSidewaysScroll(page);
      await page.reload();
      await expect(status(page)).toHaveText(TEXT[lang].pending);

      const saved = await db.registration.findUniqueOrThrow({
        where: { id: registration.id },
        include: { payments: { include: { receiptFile: true } } },
      });
      expect(saved).toMatchObject({ paymentStatus: "PENDING_REVIEW", payments: [{ status: "PENDING", amountExpected: 1600 }] });
      expect(saved.payments[0].receiptFile.originalName).toBe("sample.jpg");

      // It waits in "To review".
      await signInAndWait(page, await createTestStaff("ASSISTANT"));
      await page.goto("/payments");
      await expect(page.getByTestId("receipt-row").filter({ hasText: tag })).toHaveCount(1);
    });

    test(`${lang}: paid, covered, or no longer valid`, async ({ page }) => {
      await ensureSupportContacts();
      const { registration, path } = await linkSent({ paymentStatus: "APPROVED" });
      const open = (address = path) => page.goto(`${address}?lang=${lang}`);
      await open();
      await expect(status(page)).toHaveText(TEXT[lang].paid);
      await expect(form(page)).toHaveCount(0);
      await expectNoSidewaysScroll(page);

      // Covered by a scholarship: never says so, and never says that they paid.
      await db.registration.update({ where: { id: registration.id }, data: { paymentStatus: "COVERED_BY_SCHOLARSHIP" } });
      await open();
      await expect(page.getByTestId("payment-status")).toHaveText(COPY[lang].newForm.thanks.received);
      await expect(status(page)).toHaveCount(0);
      await expect(form(page)).toHaveCount(0);

      for (const address of [`/register/payment/${newToken()}`, `/register/payment/${registration.editToken}`]) {
        await open(address);
        await expect(page.getByTestId("payment-status")).toHaveText(COPY[lang].newForm.thanks.missing);
        await expect(page.getByRole("main")).not.toContainText(tag);
        await expect(form(page)).toHaveCount(0);
        await expectContactsOnceAtBottom(page);
        await expectNoSidewaysScroll(page);
      }
    });
  }

  test("works once registration has closed and the edit link ended", async ({ page }) => {
    const { registration, term, path } = await linkSent();
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await db.term.update({ where: { id: term.id }, data: { closesAt: yesterday } });
    await db.registration.update({ where: { id: registration.id }, data: { editTokenExpiresAt: yesterday } });
    await page.goto(path);
    await uploadReceipt(page);
    await sendButton(page).click();
    await expect(status(page)).toHaveText(TEXT.am.pending);
  });

  test("the language switch keeps the uploaded receipt and the bank, without keeping the secret", async ({ page }) => {
    const { path, paymentToken } = await linkSent();
    await page.goto(path);
    await uploadReceipt(page);
    await page.getByTestId("language-switch").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(TEXT.en.heading);
    await expect(page.getByTestId("receipt-ready")).toContainText("(sample.jpg)");
    const kept = await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }));
    expect(kept).not.toContain(paymentToken);
    await sendButton(page).click();
    await expect(status(page)).toHaveText(TEXT.en.pending);
  });

  test("open in two tabs: the second send stores nothing and shows how it stands", async ({ page, context }) => {
    const { registration, path } = await linkSent();
    const other = await context.newPage();
    for (const tab of [page, other]) {
      await tab.goto(path);
      await uploadReceipt(tab);
    }
    await sendButton(page).click();
    await expect(status(page)).toHaveText(TEXT.am.pending);
    await sendButton(other).click();
    await expect(status(other)).toHaveText(TEXT.am.pending);
    await expect(form(other)).toHaveCount(0);
    expect(await db.paymentSubmission.count({ where: { registrationId: registration.id } })).toBe(1);
  });

  test("the address stays a secret: not indexed, not cached, not told to other sites", async ({ page }) => {
    const { path } = await linkSent();
    const response = (await page.goto(path))!;
    expect(response.headers()["cache-control"]).toMatch(/no-store|no-cache/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  });

  for (const formName of ["new", "existing"] as const) {
    test(`the ${formName} form's thank-you address stays a secret too`, async ({ page }) => {
      const { registration } = await linkSent();
      const response = (await page.goto(`/register/${formName}/thanks/${registration.editToken}`))!;
      await expect(page.getByTestId("thanks-summary")).toBeVisible();
      expect(response.headers()["cache-control"]).toMatch(/no-store|no-cache/);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
    });
  }
});

const claimBox = (page: Page) => page.getByTestId("scholarship-claim-list");
const messageBox = (page: Page) => page.getByTestId("student-message-box");

/** The Admin's click, with its popup. */
async function sendLink(page: Page) {
  await page.getByTestId("send-payment-link-form").getByRole("button", { name: "Send payment link" }).click();
  const dialog = page.getByRole("dialog", { name: "Send the payment link?" });
  await expect(dialog).toContainText("The registration then waits for payment.");
  await dialog.getByRole("button", { name: "Send payment link" }).click();
  await expect(messageBox(page)).toBeVisible();
}

async function claimWithoutReceipt() {
  const place = await createTermAndCourse(tag);
  const made = await createRegistration(tag, place, {
    paymentStatus: "AWAITING_SCHOLARSHIP",
    claimsSponsorship: true,
    choice: "NEXT_COURSE",
  });
  return { ...place, ...made };
}

test.describe("Scholarship claims box: send the payment link", () => {
  for (const role of ["ADMIN", "SUPER_ADMIN"] as const) {
    test(`${role}: the box closes, the message is ready, and the student finds the page`, async ({ page, context, browserName }) => {
      test.setTimeout(90_000);
      if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const { student, registration, studentName, course, term } = await claimWithoutReceipt();
      const staff = await createTestStaff(role);
      await signInAndWait(page, staff);
      await page.goto(`/students/${student.id}`);
      await expectMessageType(page.getByTestId("scholarship-claim-flag"), "warning");
      await expect(page.getByTestId("mark-checked-form")).toHaveCount(0);
      await expectNoSidewaysScroll(page);

      await sendLink(page);
      await expect(claimBox(page)).toHaveCount(0);
      await expectAtTop(page);
      await expect(page.getByTestId("history-payment")).toContainText("Not paid");
      const { paymentToken, paymentStatus } = await db.registration.findUniqueOrThrow({ where: { id: registration.id } });
      expect(paymentStatus).toBe("NOT_SUBMITTED");
      expect(page.url()).not.toContain(paymentToken!);

      // The message, in Amharic first, word for word.
      const link = `http://127.0.0.1:3210/register/payment/${paymentToken}`;
      const texts = {
        am: `ሰላም ${studentName}፣ ለ${course.nameAm} (${term.label}) ስኮላርሺፕ እንዳለዎት ገልጸዋል፣ ነገር ግን በመዝገባችን ላይ አላገኘነውም። ምዝገባዎ እንዲቀጥል 1,600 ብር ከፍለው የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ ${link} ስህተት ከመሰለዎት ያነጋግሩን።`,
        en: `Hello ${studentName}, you told us you have a scholarship for ${course.nameEn} (${term.label}), but we couldn't find it in our records. To continue your registration, pay 1,600 birr and upload a receipt screenshot with this link: ${link} If you think this is a mistake, contact us.`,
      };
      const box = messageBox(page);
      const field = box.getByRole("textbox", { name: "Message" });
      const copy = box.getByRole("button", { name: /Copy message|Copied/ });
      const mail = box.getByRole("link", { name: "Open in email app" });
      // Right after the click Next.js renders the page through its own local address (localhost), so
      // the exact text is checked on a fresh load. On Vercel the address is always the live one.
      await expect(field).toHaveValue(new RegExp(`/register/payment/${paymentToken} `));
      await page.reload();
      await expect(field).toHaveValue(texts.am);
      await expect(field).toHaveAttribute("lang", "am");
      await expect(box).toContainText(student.email!);
      const mailed = async () => {
        const href = (await mail.getAttribute("href"))!;
        const { protocol, pathname, search } = new URL(href);
        // No "+" for a space: mail apps would show it.
        expect(search).not.toContain("+");
        const query = new URLSearchParams(search);
        return { protocol, to: decodeURIComponent(pathname), subject: query.get("subject"), body: query.get("body") };
      };
      expect(await mailed()).toEqual({
        protocol: "mailto:",
        to: student.email,
        subject: "የኮርስ ክፍያ · St. Philip College",
        body: texts.am,
      });
      await copy.click();
      await expect(copy).toHaveText("Copied");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(texts.am);

      // An edit goes along with Copy and the email, and survives a look at the other language.
      await field.fill(`${texts.am} እናመሰግናለን።`);
      await expect(copy).toHaveText("Copy message");
      expect((await mailed()).body).toBe(`${texts.am} እናመሰግናለን።`);
      await box.getByRole("button", { name: "English" }).click();
      await expect(field).toHaveValue(texts.en);
      expect(await mailed()).toMatchObject({ subject: "Course payment · St. Philip College", body: texts.en });
      await copy.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(texts.en);
      await box.getByRole("button", { name: "Amharic" }).click();
      await expect(field).toHaveValue(`${texts.am} እናመሰግናለን።`);
      await expectNoSidewaysScroll(page);

      // A reload doesn't lose it, and the change-history panel then shows who sent the link.
      await page.reload();
      await expect(field).toHaveValue(texts.am);
      await expect(page.getByTestId("change-history")).toContainText("Sent a payment link");
      await expect(page.getByTestId("change-history")).toContainText(staff.name);

      // The student: the thank-you page says the payment is missing, and leads to the payment page.
      for (const lang of LANGS) {
        await page.goto(`/register/existing/thanks/${registration.editToken}?lang=${lang}`);
        await expect(status(page)).toHaveText([TEXT[lang].unpaid]);
        const toPage = page.getByTestId("payment-page-link");
        await expect(toPage).toHaveText(TEXT[lang].upload);
        expect((await toPage.boundingBox())!.height).toBeGreaterThanOrEqual(40);
        await expectNoSidewaysScroll(page);
        await toPage.click();
        await expect(page).toHaveURL(link);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(TEXT[lang].heading);
      }
    });
  }

  test("a student without an email address: only Copy, with the phone number", async ({ page }) => {
    const { student } = await claimWithoutReceipt();
    await db.student.update({ where: { id: student.id }, data: { email: null } });
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await page.goto(`/students/${student.id}`);
    await sendLink(page);
    await expect(messageBox(page)).toContainText("0911 000 111");
    await expect(messageBox(page).getByRole("button", { name: "Copy message" })).toBeVisible();
    await expect(messageBox(page).getByRole("link")).toHaveCount(0);
  });

  test("a blocked clipboard says so and never “Copied”", async ({ page }) => {
    const { student } = await claimWithoutReceipt();
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("blocked")) } });
    });
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await page.goto(`/students/${student.id}`);
    await sendLink(page);
    const copy = messageBox(page).getByRole("button", { name: "Copy message" });
    await copy.click();
    await expect(messageBox(page).getByRole("alert")).toContainText("Your browser didn't allow copying.");
    await expect(copy).toBeVisible();
  });

  for (const role of ["TEACHER", "ASSISTANT"] as const) {
    test(`${role}: no button, no message, and the secret isn't in the page`, async ({ page }) => {
      const { student, registration } = await claimWithoutReceipt();
      await signInAndWait(page, await createTestStaff(role));
      await page.goto(`/students/${student.id}`);
      await expect(claimBox(page)).toBeVisible();
      await expect(claimBox(page).getByRole("button")).toHaveCount(0);

      const paymentToken = newToken();
      await db.registration.update({ where: { id: registration.id }, data: { paymentStatus: "NOT_SUBMITTED", paymentToken } });
      await page.goto(`/students/${student.id}?message=${registration.id}`);
      await expect(page.getByTestId("history-payment")).toContainText("Not paid");
      await expect(messageBox(page)).toHaveCount(0);
      expect(await page.content()).not.toContain(paymentToken);
    });
  }

  test("a claim that came with a receipt keeps “Mark as checked”", async ({ page }) => {
    const place = await createTermAndCourse(tag);
    const { student, registration } = await createRegistration(tag, place, { claimsSponsorship: true, choice: "NEXT_COURSE" });
    await addReceipt(tag, registration);
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("send-payment-link-form")).toHaveCount(0);
    const mark = page.getByTestId("mark-checked-form");
    await expectBeside(mark.getByTestId("mark-checked-hint"), mark.getByRole("button", { name: "Mark as checked" }));
  });

  test("the claim changed since the page was opened: the reason shows, and nothing is sent", async ({ page }) => {
    const { student, registration } = await claimWithoutReceipt();
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await page.goto(`/students/${student.id}`);
    await addReceipt(tag, registration);
    await db.registration.update({ where: { id: registration.id }, data: { paymentStatus: "PENDING_REVIEW" } });
    await page.getByTestId("send-payment-link-form").getByRole("button", { name: "Send payment link" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Send payment link" }).click();
    await expect(page.getByTestId("flags-message").getByTestId("form-error")).toContainText("isn't waiting for a payment link any more");
    await expect(messageBox(page)).toHaveCount(0);
    expect((await db.registration.findUniqueOrThrow({ where: { id: registration.id } })).paymentToken).toBeNull();
  });
});

test("nothing is cut off at 360, 768, 1024 and 1280px", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "sets its own widths");
  test.setTimeout(90_000);
  const { student, registration, path } = await linkSent({ name: "Gebremedhin-Woldegabriel Haileselassie", choice: "NEXT_COURSE" });
  await db.student.update({
    where: { id: student.id },
    data: { email: `gebremedhin.woldegabriel.haileselassie.${tag}@very-long-domain-name.example.com`.toLowerCase() },
  });
  await db.bankAccount.create({
    data: { bankName: `Commercial Bank of Ethiopia ${tag}`, accountName: "St. Philip College Holy Sophia", accountNumber: "1000223344556677" },
  });
  await signInAndWait(page, await createTestStaff("ADMIN"));
  for (const [address, testId] of [
    [path, "payment-page"],
    [`${path}?lang=en`, "payment-page"],
    [`/register/existing/thanks/${registration.editToken}?lang=am`, "thanks-status-block"],
    [`/students/${student.id}?message=${registration.id}`, "student-message-box"],
  ]) {
    await page.goto(address);
    for (const width of [360, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.getByTestId(testId)).toBeVisible();
      await expectNoSidewaysScroll(page);
      const sticksOut = await page.getByTestId(testId).evaluate((root) =>
        [root, ...root.querySelectorAll<HTMLElement>("*")]
          .filter((el) => el.getBoundingClientRect().width && getComputedStyle(el).position !== "absolute")
          .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5)
          .map((el) => `${el.tagName} "${el.textContent?.trim().slice(0, 40)}"`),
      );
      expect(sticksOut, `${address} at ${width}px`).toEqual([]);
    }
  }
});
