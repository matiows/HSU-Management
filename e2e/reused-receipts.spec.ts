import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { addPastRegistration, createExistingStudent, findAndPick, useOwnNetwork } from "./existing-helpers";
import {
  createTestCourse,
  createTestStaff,
  createTestTerm,
  expectMessageType,
  expectNoSidewaysScroll,
  expectTapArea,
  pickOption,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";
import {
  addReceipt,
  createRegistration,
  createTermAndCourse,
  createWaitingReceipt,
  newPaymentToken,
  ownPicture,
  paymentDb as db,
  removePaymentData,
} from "./payment-helpers";

/** Slice 7 ticket 07: a receipt that was already used, and a course the student chose with nothing on file. */

const HEIC = readFileSync(join(__dirname, "../tests/fixtures/sample.heic"));
const HOUR = 60 * 60 * 1000;
const LANGS = ["am", "en"] as const;
/** Spelled out, so a wrong text in the code fails. */
const USED = "This receipt was already used";
const CHECK = "No past courses on file. Check that this is the right course.";
const PENDING = { am: "ደረሰኝዎ ለግምገማ በመጠባበቅ ላይ ነው።", en: "Your receipt is pending review." };

let tag: string;

test.beforeEach(() => {
  tag = testTag();
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

const used = (page: Page) => page.getByTestId("used-before");
const usedRows = (page: Page) => used(page).getByRole("listitem");
const check = (page: Page) => page.getByTestId("check-course");
const row = (page: Page, name: string) => page.getByTestId("receipt-row").filter({ hasText: `${name} ${tag}` });
const mark = (page: Page, name: string) => row(page, name).getByTestId("used-before-mark");
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);
const openReceipt = (page: Page, id: string) => page.goto(`/payments/receipts/${id}`);

test.describe("a receipt that was already used", () => {
  test("names each earlier one with its term, its state and a link; the reviewer still decides", async ({ page, isMobile }) => {
    test.setTimeout(60_000);
    const body = ownPicture();
    const [place, nextPlace] = [await createTermAndCourse(tag), await createTermAndCourse(`${tag}B`)];
    const add = async (name: string, at: typeof place, hours: number, file = body) => {
      const { registration } = await createRegistration(tag, at, { name });
      return addReceipt(tag, registration, { createdAt: ago(hours), body: file });
    };
    const first = await add("Oldest", place, 50);
    const second = await add("Between", nextPlace, 40);
    const last = await add("Newest", nextPlace, 30);
    await add("Different", place, 20, ownPicture());
    const staff = await createTestStaff("ASSISTANT");
    const review = { reviewedById: staff.id, reviewedAt: new Date() };
    await db.paymentSubmission.update({ where: { id: second.id }, data: { ...review, status: "DECLINED", reviewReason: "unreadable" } });

    await signInAndWait(page, staff);
    await page.goto("/payments");
    await expect(mark(page, "Newest")).toHaveText("Already used");
    for (const name of ["Oldest", "Different"]) {
      await expect(row(page, name)).toHaveCount(1);
      await expect(mark(page, name)).toHaveCount(0);
    }
    await expectNoSidewaysScroll(page);

    await row(page, "Newest").getByRole("link").click();
    await expect(used(page)).toContainText(USED);
    await expectMessageType(used(page), "warning");
    await expect(usedRows(page)).toHaveText([
      `Between ${tag}${nextPlace.term.label} · Declined`,
      `Oldest ${tag}${place.term.label} · To review`,
    ]);
    if (isMobile) await expectTapArea(used(page).getByRole("link"));
    await expect(used(page)).toBeInViewport(); // the first thing the reviewer sees
    await expectNoSidewaysScroll(page);

    // The first one is approved meanwhile: read again each time.
    await db.paymentSubmission.update({ where: { id: first.id }, data: { ...review, status: "APPROVED" } });
    await page.reload();
    await expect(usedRows(page).nth(1)).toContainText("Approved");

    await used(page).getByRole("link", { name: `Oldest ${tag}` }).click();
    await expect(page).toHaveURL(`/payments/receipts/${first.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Receipt from Oldest ${tag}`);
    await expect(used(page)).toHaveCount(0);

    await openReceipt(page, last.id);
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByTestId("receipt-message")).toContainText("Receipt approved.");
    await expect(page.getByTestId("receipt-status")).toHaveText("Approved");
    await expect(used(page)).toBeVisible();
  });

  test("the same student sends the declined file again: it counts too, beside their earlier receipts", async ({ page }) => {
    const body = ownPicture();
    const { registration, payment } = await createWaitingReceipt(tag, { body });
    const staff = await createTestStaff("ADMIN");
    const declined = await addReceipt(tag, registration, { createdAt: ago(24), body });
    await db.paymentSubmission.update({
      where: { id: declined.id },
      data: { status: "DECLINED", reviewedById: staff.id, reviewedAt: new Date(), reviewReason: "unreadable" },
    });
    await signInAndWait(page, staff);
    await openReceipt(page, payment.id);
    await expect(usedRows(page)).toHaveCount(1);
    await expect(usedRows(page)).toContainText("Declined");
    await expect(usedRows(page).getByRole("link")).toHaveAttribute("href", `/payments/receipts/${declined.id}`);
    await expect(page.getByTestId("earlier-receipts").getByRole("listitem")).toHaveCount(1);
  });

  test("an iPhone picture sent twice through the real page is recognised", async ({ page }) => {
    test.setTimeout(90_000);
    const place = await createTermAndCourse(tag);
    const receipts: string[] = [];
    for (const name of ["Sender", "Friend"]) {
      const paymentToken = newPaymentToken();
      const { registration } = await createRegistration(tag, place, { name, paymentStatus: "NOT_SUBMITTED", paymentToken });
      await page.goto(`/register/payment/${paymentToken}?lang=en`);
      await page.getByTestId("receipt-input").setInputFiles({ name: "IMG_0001.HEIC", mimeType: "image/heic", buffer: HEIC });
      await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("send-receipt").click();
      await expect(page.getByTestId("thanks-status-line")).toHaveText(PENDING.en, { timeout: 30_000 });
      receipts.push((await db.paymentSubmission.findFirstOrThrow({ where: { registrationId: registration.id } })).id);
    }
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await openReceipt(page, receipts[1]);
    // Another test may send the same picture at the same time.
    await expect(usedRows(page).filter({ hasText: tag })).toHaveText([`Sender ${tag}${place.term.label} · To review`]);
    await openReceipt(page, receipts[0]);
    await expect(page.getByTestId("receipt-details")).toBeVisible();
    await expect(usedRows(page).filter({ hasText: tag })).toHaveCount(0);
  });
});

test.describe("students notice nothing", () => {
  /** What the site answers to everything this page sends. */
  function collectAnswers(page: Page) {
    const answers: string[] = [];
    page.on("response", async (response) => {
      if (response.request().method() !== "GET") answers.push(await response.text().catch(() => ""));
    });
    return answers;
  }

  for (const lang of LANGS) {
    test(`the payment page, the New form and the Existing form take it like any other (${lang})`, async ({ page }) => {
      test.setTimeout(120_000);
      await useOwnNetwork(page, tag);
      const body = ownPicture();
      const starter = await db.course.findFirstOrThrow({ where: { active: true }, orderBy: { sequence: "asc" } });
      const own = await createTestCourse(tag);
      const term = await createTestTerm(testTermLabel(tag), [starter.id, own.id], { opensAt: ago(1) });
      const termCourse = await db.termCourse.findFirstOrThrow({ where: { termId: term.id, courseId: own.id } });
      const place = { term, course: own, termCourse };
      const first = await createRegistration(tag, place, { name: "Zebraquilt" });
      const { receiptFileId } = await addReceipt(tag, first.registration, { createdAt: ago(5), body });
      const { sha256 } = await db.storedFile.findUniqueOrThrow({ where: { id: receiptFileId } });
      const answers = collectAnswers(page);

      const upload = async () => {
        await page.getByTestId("receipt-input").setInputFiles({ name: "slip.jpg", mimeType: "image/jpeg", buffer: body });
        await expect(page.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
      };
      const pickTerm = async () => {
        const picker = page.getByTestId("term-picker");
        if (await picker.isVisible()) await pickOption(picker, term.id);
      };
      const expectNothingSaid = async () => {
        await expect(page.getByTestId("thanks-status-line")).toHaveText([PENDING[lang]], { timeout: 15_000 });
        await expectNoSidewaysScroll(page);
        for (const text of [...answers, await page.content()]) {
          expect(text).not.toContain("Zebraquilt");
          expect(text).not.toContain(sha256!);
          expect(text).not.toMatch(/already used|sha256|fingerprint/i);
        }
      };

      const paymentToken = newPaymentToken();
      await createRegistration(tag, place, { name: "Payer", paymentStatus: "NOT_SUBMITTED", paymentToken });
      await page.goto(`/register/payment/${paymentToken}?lang=${lang}`);
      await upload();
      await page.getByTestId("send-receipt").click();
      await expectNothingSaid();

      await page.goto(`/register/new?lang=${lang}`);
      await page.getByTestId("field-first-name").fill("Abebe");
      await page.getByTestId("field-middle-name").fill("Tesfaye");
      await page.getByTestId("field-last-name").fill(tag);
      await page.getByTestId("field-phone").fill(`09${Math.floor(10_000_000 + Math.random() * 89_999_999)}`);
      await page.getByTestId("field-email").fill(`new-${tag.toLowerCase()}@example.com`);
      await page.getByTestId("continue-basic").click();
      await expect(page.getByTestId("course-confirm")).toBeVisible();
      await pickTerm();
      await upload();
      await page.getByTestId("submit-new-form").click();
      await expect(page).toHaveURL(/\/register\/new\/thanks\//, { timeout: 15_000 });
      await expectNothingSaid();

      const existing = await createExistingStudent(tag);
      await page.goto(`/register/existing?lang=${lang}`);
      await findAndPick(page, `existing${tag}`);
      await pickTerm();
      await page.getByTestId("course-card").filter({ hasText: tag }).click();
      await upload();
      await page.getByTestId("submit-existing-form").click();
      await expect(page).toHaveURL(/\/register\/existing\/thanks\//, { timeout: 15_000 });
      await expectNothingSaid();
      expect(answers.length).toBeGreaterThanOrEqual(6); // uploads and forms

      // Staff see it on all three. Only the student of the Existing form chose from every course.
      await signInAndWait(page, await createTestStaff("ASSISTANT"));
      const receipts = await db.paymentSubmission.findMany({
        where: { registration: { termId: term.id }, receiptFileId: { not: receiptFileId } },
        include: { registration: true },
        orderBy: { createdAt: "asc" },
      });
      expect(receipts).toHaveLength(3);
      for (const [n, receipt] of receipts.entries()) {
        await openReceipt(page, receipt.id);
        await expect(usedRows(page)).toHaveCount(n + 1);
        await expect(check(page)).toHaveCount(receipt.registration.studentId === existing.id ? 1 : 0);
      }
    });
  }
});

test.describe("the course was chosen with nothing on file", () => {
  test("says so for the Existing form, until a course is on file; approving stays possible", async ({ page }) => {
    const { student, payment } = await createWaitingReceipt(tag, { source: "CSV_IMPORT", choice: "NEXT_COURSE" });
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await openReceipt(page, payment.id);
    await expect(check(page)).toHaveText(CHECK);
    await expectMessageType(check(page), "warning");
    await expectNoSidewaysScroll(page);
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByTestId("receipt-message")).toContainText("Receipt approved.");
    await expect(check(page)).toBeVisible();

    await addPastRegistration(tag, student.id, (await createTestCourse(`${tag}P`)).id, "PASSED");
    await page.reload();
    await expect(page.getByTestId("receipt-details")).toBeVisible();
    await expect(check(page)).toHaveCount(0);
  });

  test("not for the New form", async ({ page }) => {
    const { payment } = await createWaitingReceipt(tag);
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await openReceipt(page, payment.id);
    await expect(page.getByTestId("receipt-details")).toBeVisible();
    await expect(check(page)).toHaveCount(0);
  });

  test("came through the New form, cancelled by staff, registered again with the Existing form", async ({ page }) => {
    test.setTimeout(90_000);
    await useOwnNetwork(page, tag);
    const place = await createTermAndCourse(tag);
    await db.term.update({ where: { id: place.term.id }, data: { opensAt: ago(1) } });
    const { student, registration, studentName } = await createRegistration(tag, place, {
      name: "Again",
      paymentStatus: "DECLINED",
      paymentToken: newPaymentToken(),
    });
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto(`/students/${student.id}`);
    await page.getByRole("button", { name: /^Cancel registration/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").fill("Registered twice");
    await dialog.getByRole("button", { name: "Cancel registration" }).click();
    await expect.poll(() => db.registration.count({ where: { id: registration.id } })).toBe(0);

    const visitor = await page.context().browser()!.newPage();
    await useOwnNetwork(visitor, tag);
    await visitor.goto("/register/existing?lang=en");
    await findAndPick(visitor, studentName);
    const picker = visitor.getByTestId("term-picker");
    if (await picker.isVisible()) await pickOption(picker, place.term.id);
    const card = visitor.getByTestId("course-card").filter({ hasText: tag });
    if ((await card.getAttribute("aria-checked")) !== "true") await card.click();
    await visitor.getByTestId("receipt-input").setInputFiles({ name: "slip.jpg", mimeType: "image/jpeg", buffer: ownPicture() });
    await expect(visitor.getByTestId("receipt-ready")).toBeVisible({ timeout: 15_000 });
    await visitor.getByTestId("submit-existing-form").click();
    await expect(visitor).toHaveURL(/\/register\/existing\/thanks\//, { timeout: 15_000 });
    await visitor.close();

    const { payments } = await db.registration.findFirstOrThrow({ where: { studentId: student.id }, include: { payments: true } });
    await openReceipt(page, payments[0].id);
    await expect(check(page)).toHaveText(CHECK);
  });
});

test("nothing is cut off at 360, 768, 1024 and 1280px, with everything there can be", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "sets its own widths");
  test.setTimeout(120_000);
  const staff = await createTestStaff("ADMIN", { name: `Weyzero Alemnesh Gebremariam ${tag}` });
  const place = await createTermAndCourse(tag);
  const body = ownPicture();
  const names = ["Gebremedhin-Woldegabriel Haileselassie Tekle", "Woldegebrielhaileselassie".repeat(2), "Abebe"];
  const review = { reviewedById: staff.id, reviewedAt: new Date() };
  const states = [{ status: "APPROVED" }, { status: "DECLINED", reviewReason: "notArrived" }, { status: "PENDING" }] as const;
  for (const [n, name] of names.entries()) {
    const { registration } = await createRegistration(tag, place, { name });
    const receipt = await addReceipt(tag, registration, { createdAt: ago(90 - n), body });
    if (states[n].status !== "PENDING") {
      await db.paymentSubmission.update({ where: { id: receipt.id }, data: { ...states[n], ...review } });
    }
  }
  const { registration, student, course } = {
    ...place,
    ...(await createRegistration(tag, place, {
      name: "Weletemariam-Yohannes Gebrekirstos",
      source: "CSV_IMPORT",
      wantsScholarship: true,
      paymentToken: newPaymentToken(),
    })),
  };
  await db.scholarshipApplication.create({
    data: { studentId: student.id, registrationId: registration.id, answers: {}, courses: { create: { courseId: course.id } } },
  });
  for (const hours of [48, 24]) {
    const earlier = await addReceipt(tag, registration, { createdAt: ago(hours) });
    await db.paymentSubmission.update({ where: { id: earlier.id }, data: { ...review, status: "DECLINED", reviewReason: "lessThanFee" } });
  }
  const last = await addReceipt(tag, registration, { body });
  await signInAndWait(page, staff);

  for (const [path, testId] of [
    [`/payments/receipts/${last.id}`, "receipt-page"],
    ["/payments", "receipt-list"],
  ]) {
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
  }
  await openReceipt(page, last.id);
  await expect(usedRows(page)).toHaveCount(3);
  for (const testId of ["check-course", "open-scholarship", "earlier-receipts", "review-form"]) {
    await expect(page.getByTestId(testId)).toBeVisible();
  }
});
