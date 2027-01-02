import { expect, test, type Page } from "@playwright/test";
import {
  createTestStaff,
  expectBeside,
  expectMessageType,
  expectNoSidewaysScroll,
  openSidebar,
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

/** Slice 7 ticket 01: Payment review, one receipt, and what approving changes elsewhere. */

const NO_ACCESS = "You don't have access to this page.";
const CONFIRMED = { am: "ክፍያዎ ተረጋግጧል። እናመሰግናለን።", en: "Your payment is confirmed. Thank you." };
const HOUR = 60 * 60 * 1000;

let tag: string;

test.beforeEach(() => {
  tag = testTag();
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

const receiptRow = (page: Page, text = tag) => page.getByTestId("receipt-row").filter({ hasText: text });

/** The text of these elements is all visible: not cut off sideways and not sticking out of the screen. */
async function expectNothingCutOff(page: Page, testId: string) {
  await expectNoSidewaysScroll(page);
  const problems = await page.getByTestId(testId).first().evaluate((root) =>
    [root, ...root.querySelectorAll<HTMLElement>("*")].flatMap((el) => {
      const box = el.getBoundingClientRect();
      if (!box.width || !el.textContent?.trim() || getComputedStyle(el).position === "absolute") return [];
      const name = `${el.tagName} "${el.textContent.trim().slice(0, 40)}"`;
      if (box.right > window.innerWidth + 0.5) return [`${name} sticks out of the screen`];
      if (getComputedStyle(el).overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1) return [`${name} is cut off`];
      return [];
    }),
  );
  expect(problems).toEqual([]);
}

test.describe("who can open Payment review", () => {
  for (const role of ["ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const) {
    test(`${role} opens it from the sidebar and from the home page`, async ({ page }) => {
      await createWaitingReceipt(tag);
      await signInAndWait(page, await createTestStaff(role));
      await (await openSidebar(page)).getByRole("link", { name: "Payment review" }).click();
      await expect(page).toHaveURL("/payments");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Payment review");
      await page.goto("/home");
      await page.getByRole("link", { name: /^\d+ receipts? to review, / }).click();
      await expect(page).toHaveURL("/payments");
    });
  }

  test("a Teacher doesn't see it, and a direct visit shows no access, on every page and for the file", async ({ page }) => {
    const { payment } = await createWaitingReceipt(tag);
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await expect((await openSidebar(page)).getByTestId("nav-paymentReview")).toHaveCount(0);
    await expect(page.getByTestId("home-page")).not.toContainText(/receipt|paid/);
    for (const path of ["/payments", "/payments/reviewed", `/payments/receipts/${payment.id}`]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(NO_ACCESS);
      await expect(page.getByRole("main")).not.toContainText(tag);
    }
    const file = await page.request.get(`/payments/receipts/${payment.id}/file`, { maxRedirects: 0 });
    expect(file.status()).toBe(403);
    expect(await file.text()).toBe(NO_ACCESS);
  });
});

test.describe("the receipt's file", () => {
  test("opens only through a signed address made for signed-in reviewers", async ({ page, playwright, baseURL }) => {
    const { payment } = await createWaitingReceipt(tag);
    const path = `/payments/receipts/${payment.id}/file`;

    const visitor = await playwright.request.newContext({ baseURL });
    const refused = await visitor.get(path, { maxRedirects: 0 });
    expect(refused.status()).toBe(307);
    expect(refused.headers().location).toBe(`/?next=${encodeURIComponent(path)}`);

    const staff = await createTestStaff("ASSISTANT");
    await signInAndWait(page, staff);
    const opened = await page.request.get(path, { maxRedirects: 0 });
    expect(opened.status()).toBe(302);
    expect(opened.headers()["cache-control"]).toContain("no-store");
    const address = new URL(opened.headers().location);
    expect(address.pathname).toContain("/object/sign/");
    expect((await visitor.get(address.href)).status()).toBe(200);
    expect((await visitor.get(address.origin + address.pathname)).ok()).toBe(false);

    // The page itself holds neither the file's address nor the key.
    const html = await (await page.request.get(`/payments/receipts/${payment.id}`)).text();
    expect(html).not.toContain("/object/sign/");
    expect(html).not.toContain(process.env.SUPABASE_SECRET_KEY!);

    // The role is read each time: once taken away, the same signed-in person gets nothing.
    await db.staffUser.update({ where: { id: staff.id }, data: { role: "TEACHER" } });
    expect((await page.request.get(path, { maxRedirects: 0 })).status()).toBe(403);
    await visitor.dispose();
  });
});

test.describe("the lists", () => {
  test("To review: oldest first, with student, term, course and how long it has waited", async ({ page }) => {
    const place = await createTermAndCourse(tag);
    const add = async (name: string, hours: number) =>
      addReceipt(tag, (await createRegistration(tag, place, { name })).registration, {
        createdAt: new Date(Date.now() - hours * HOUR),
      });
    await add("Second", 3);
    await add("First", 50);

    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto("/payments");
    const rows = receiptRow(page);
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(`First ${tag}`);
    await expect(rows.nth(0)).toContainText("2 days");
    await expect(rows.nth(1)).toContainText(`Second ${tag}`);
    await expect(rows.nth(1)).toContainText("3 hours");
    await expect(rows.nth(0)).toContainText(place.term.label);
    await expect(rows.nth(0)).toContainText(place.course.nameEn);

    // The number waiting is on the tab (other tests add and review receipts meanwhile).
    const tab = page.getByRole("navigation", { name: "Payment review" }).getByRole("link", { name: /^To review \d+$/ });
    await expect(tab).toHaveAttribute("aria-current", "page");
    expect(Number((await tab.textContent())!.match(/\d+/)![0])).toBeGreaterThanOrEqual(2);
    await expectNoSidewaysScroll(page);

    await rows.nth(0).getByRole("link").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Receipt from First ${tag}`);
  });
});

test.describe("one receipt", () => {
  test("shows the picture and everything to compare; Approve marks it paid", async ({ page }) => {
    test.setTimeout(60_000);
    const { student, studentName, registration, payment, term, course } = await createWaitingReceipt(tag);
    const staff = await createTestStaff("ASSISTANT");
    await signInAndWait(page, staff);
    await page.goto(`/payments/receipts/${payment.id}`);

    const picture = page.getByRole("img", { name: `Receipt from ${studentName}` });
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
    const details = page.getByTestId("receipt-details");
    for (const text of ["0911 000 111", student.email!, term.label, course.nameEn, "1,600 Birr", "Not picked"]) {
      await expect(details).toContainText(text);
    }
    await expect(details.getByRole("link", { name: studentName })).toHaveAttribute("href", `/students/${student.id}`);
    await expect(page.getByTestId("receipt-status")).toHaveText("To review");
    await expectNoSidewaysScroll(page);

    const [opened] = await Promise.all([
      page.context().waitForEvent("page"),
      page.getByRole("link", { name: "Open in a new tab" }).click(),
    ]);
    await opened.waitForURL(/\/object\/sign\//);
    await opened.close();

    const approve = page.getByRole("button", { name: "Approve", exact: true });
    const spot = await approve.boundingBox();
    await approve.click();
    const done = page.getByTestId("receipt-message").getByTestId("form-success");
    await expect(done).toHaveText("Receipt approved.");
    await expect(done).toBeInViewport();
    expect(Math.abs((await done.boundingBox())!.y - spot!.y)).toBeLessThan(200);
    await expect(page.getByTestId("receipt-status")).toHaveText("Approved");
    await expect(page.getByTestId("receipt-review")).toHaveText(new RegExp(`^Approved by ${staff.name}, \\d+ \\w+ \\d{4}, .+$`));
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);

    expect((await db.registration.findUniqueOrThrow({ where: { id: registration.id } })).paymentStatus).toBe("APPROVED");

    // Gone from To review, first in Reviewed with who and when.
    await page.goto("/payments");
    await expect(receiptRow(page)).toHaveCount(0);
    await page.getByRole("link", { name: "Reviewed" }).click();
    await expect(page).toHaveURL("/payments/reviewed");
    await expect(receiptRow(page)).toContainText(`Approved by ${staff.name}`);
    await expectNoSidewaysScroll(page);

    // The student: Active, paid, and one entry in the change history.
    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("student-page")).toContainText("Active");
    await expect(page.getByTestId("history-payment")).toContainText("Paid");
    await expect(page.getByTestId("change-history-entry")).toHaveCount(1);
    await expect(page.getByTestId("change-history-entry")).toContainText("Approved a receipt");
    await expect(page.getByTestId("change-history-entry")).toContainText(staff.name);
  });

  test("a PDF opens in a new tab", async ({ page }) => {
    const { payment } = await createWaitingReceipt(tag, { file: "pdf" });
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await page.goto(`/payments/receipts/${payment.id}`);
    const open = page.getByRole("link", { name: "Open the PDF in a new tab" });
    await expect(open).toHaveAttribute("target", "_blank");
    await expect(page.getByRole("img", { name: /^Receipt from/ })).toHaveCount(0);
    const file = await page.request.get((await open.getAttribute("href"))!);
    expect(file.headers()["content-type"]).toBe("application/pdf");
    await expectNoSidewaysScroll(page);
  });

  test("says so when the picture can't be loaded", async ({ page }) => {
    const { payment } = await createWaitingReceipt(tag);
    await db.storedFile.update({ where: { id: payment.receiptFileId }, data: { path: `HSU/e2e/${tag}/gone.jpg` } });
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await page.goto(`/payments/receipts/${payment.id}`);
    const message = page.getByTestId("receipt-file-error");
    await expect(message).toContainText("The receipt can't be shown here. Open it in a new tab, or reload the page.");
    await expectMessageType(message, "error");
  });

  test("lists earlier receipts of the same registration", async ({ page }) => {
    const { registration, payment } = await createWaitingReceipt(tag);
    const staff = await createTestStaff("ADMIN");
    const earlier = await addReceipt(tag, registration, { createdAt: new Date(Date.now() - 24 * HOUR) });
    await db.paymentSubmission.update({
      where: { id: earlier.id },
      data: { status: "DECLINED", reviewedById: staff.id, reviewedAt: new Date() },
    });
    await signInAndWait(page, staff);
    await page.goto(`/payments/receipts/${payment.id}`);
    const list = page.getByTestId("earlier-receipts");
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list).toContainText(`Declined by ${staff.name}`);
    await list.getByRole("link").click();
    await expect(page).toHaveURL(`/payments/receipts/${earlier.id}`);
    await expect(page.getByTestId("receipt-status")).toHaveText("Declined");
    await expect(page.getByTestId("earlier-receipts")).toHaveCount(0);
  });

  test("the second of two reviewers reads who already approved it", async ({ page, browser }) => {
    test.setTimeout(60_000);
    const { payment } = await createWaitingReceipt(tag);
    const [first, second] = [await createTestStaff("ASSISTANT"), await createTestStaff("ADMIN")];
    const other = await (await browser.newContext()).newPage();
    await signInAndWait(page, first);
    await signInAndWait(other, second);
    await page.goto(`/payments/receipts/${payment.id}`);
    await other.goto(`/payments/receipts/${payment.id}`);

    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByTestId("receipt-message")).toContainText("Receipt approved.");
    await other.getByRole("button", { name: "Approve & next" }).click();
    const refused = other.getByTestId("receipt-message").getByTestId("form-error");
    await expect(refused).toContainText(`Already reviewed. Approved by ${first.name},`);
    await expect(refused).toContainText("Nothing was changed.");
    await expect(other).toHaveURL(`/payments/receipts/${payment.id}`);
    // The page now shows how it stands.
    await expect(other.getByTestId("receipt-status")).toHaveText("Approved");
    await expect(other.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
    expect(await db.auditEntry.count({ where: { entityId: payment.registrationId } })).toBe(1);
    await other.context().close();
  });

  test("a registration the student cancelled meanwhile", async ({ page }) => {
    const { payment, registration } = await createWaitingReceipt(tag);
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto(`/payments/receipts/${payment.id}`);
    const visitor = await page.context().browser()!.newPage();
    await visitor.goto(`/register/new/thanks/${registration.editToken}?lang=en`);
    await visitor.getByTestId("cancel-registration").click();
    await visitor.getByTestId("confirm-cancel").click();
    await expect(visitor.getByTestId("thanks-cancelled")).toBeVisible();
    await visitor.close();

    const approve = page.getByRole("button", { name: "Approve", exact: true });
    await approve.click();
    const refused = page.getByTestId("receipt-message").getByTestId("form-error");
    await expect(refused).toHaveText("This registration was cancelled.");
    await expectBeside(refused, approve);

    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Receipt not found");
  });
});

test.describe("the receipt is seen before it can be approved or declined", () => {
  const buttons = (page: Page) =>
    ["Approve", "Approve & next", "Decline", "Decline & next"].map((name) => page.getByRole("button", { name, exact: true }));
  const expectButtons = async (page: Page, state: "on" | "off") => {
    for (const button of buttons(page)) await expect(button).toBeEnabled({ enabled: state === "on" });
  };
  const hint = (page: Page) => page.getByTestId("review-hint");

  /** Opens a receipt whose picture doesn't arrive until `arrive()`, with the page's clock in the test's hands. */
  async function openSlowPicture(page: Page) {
    const { payment } = await createWaitingReceipt(tag);
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    let arrive = () => {};
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    await page.route("**/payments/receipts/*/file", async (route) => {
      await arrived;
      await route.continue().catch(() => {});
    });
    await page.clock.install();
    await page.goto(`/payments/receipts/${payment.id}`, { waitUntil: "commit" });
    await expect(page.getByTestId("receipt-details")).toBeVisible();
    return { arrive };
  }

  test("a picture: the buttons work once it has loaded", async ({ page }) => {
    const { arrive } = await openSlowPicture(page);
    await expect(hint(page)).toHaveText("Waiting for the receipt to load…");
    await expectButtons(page, "off");
    arrive();
    await expectButtons(page, "on");
    await expect(hint(page)).toHaveCount(0);
  });

  test("a picture that doesn't arrive: the buttons work after 10 seconds", async ({ page }) => {
    const { arrive } = await openSlowPicture(page);
    await expect(hint(page)).toBeVisible(); // the page counts
    await expectButtons(page, "off");
    await page.clock.fastForward(10_000);
    await expectButtons(page, "on");
    arrive();
  });

  test("a picture opened in a new tab: the buttons work at once", async ({ page }) => {
    const { arrive } = await openSlowPicture(page);
    await expect(hint(page)).toBeVisible();
    await expectButtons(page, "off");
    await page.getByRole("link", { name: "Open in a new tab" }).click();
    await expectButtons(page, "on");
    arrive();
  });

  test("a PDF: open it first, then the buttons count from 5 to 1", async ({ page }) => {
    const { payment, registration } = await createWaitingReceipt(tag, { file: "pdf" });
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.clock.install({ time: new Date("2027-01-04T08:00:00Z") });
    await page.goto(`/payments/receipts/${payment.id}`);
    await expect(hint(page)).toHaveText("Open the PDF first.");
    await expectButtons(page, "off");
    await page.clock.pauseAt(new Date("2027-01-04T08:10:00Z"));
    await expectButtons(page, "off"); // waiting alone never turns them on

    const spots = await Promise.all(buttons(page).map((button) => button.boundingBox()));
    await page.getByRole("link", { name: "Open the PDF in a new tab" }).click();
    for (const count of ["5", "4", "3", "2", "1"]) {
      await expect(page.getByTestId("review-countdown")).toHaveText([count, count, count, count]);
      await expectButtons(page, "off");
      await expectNoSidewaysScroll(page);
      await page.clock.runFor(1000);
    }
    await expect(page.getByTestId("review-countdown")).toHaveCount(0);
    await expectButtons(page, "on");
    for (const [n, button] of buttons(page).entries()) expect((await button.boundingBox())!.y).toBe(spots[n]!.y);

    await page.clock.resume();
    await buttons(page)[0].click();
    await expect(page.getByTestId("receipt-message")).toContainText("Receipt approved.");
    expect((await db.registration.findUniqueOrThrow({ where: { id: registration.id } })).paymentStatus).toBe("APPROVED");
  });

  test("each receipt starts over", async ({ page }) => {
    const { payment, registration } = await createWaitingReceipt(tag);
    await addReceipt(tag, registration, { file: "pdf", createdAt: new Date(Date.now() - HOUR) });
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto(`/payments/receipts/${payment.id}`);
    await expectButtons(page, "on");
    await page.getByTestId("earlier-receipts").getByRole("link").click();
    await expect(hint(page)).toHaveText("Open the PDF first.");
    await expectButtons(page, "off");
  });
});

test.describe("student page", () => {
  test("each course shows its payment state; past courses show none", async ({ page }) => {
    test.setTimeout(60_000);
    const place = await createTermAndCourse(tag);
    const student = async (options: Parameters<typeof createRegistration>[2]) =>
      (await createRegistration(tag, place, options)).student.id;
    await signInAndWait(page, await createTestStaff("TEACHER"));
    for (const [paymentStatus, label] of [
      ["APPROVED", "Paid"],
      ["PENDING_REVIEW", "Receipt to review"],
      ["DECLINED", "Receipt declined"],
      ["NOT_SUBMITTED", "Not paid"],
      ["AWAITING_SCHOLARSHIP", "Waiting for scholarship"],
    ] as const) {
      await page.goto(`/students/${await student({ paymentStatus })}`);
      // After the state only "Change course or term", which every role has.
      await expect(page.getByTestId("history-payment")).toHaveText(new RegExp(`^Payment${label}Change course or term`));
    }
    for (const choice of ["STAFF_SELECTED", "IMPORTED_HISTORY"] as const) {
      await page.goto(`/students/${await student({ choice, paymentStatus: "NOT_SUBMITTED" })}`);
      await expect(page.getByTestId("history-row")).toHaveCount(1);
      await expect(page.getByTestId("history-payment")).toHaveCount(0);
    }
  });

  for (const role of ["ASSISTANT", "ADMIN", "TEACHER"] as const) {
    test(`${role} ${role === "TEACHER" ? "sees the state but no link to the receipt" : "opens the receipt from there"}`, async ({ page }) => {
      const { student, payment } = await createWaitingReceipt(tag);
      await signInAndWait(page, await createTestStaff(role));
      await page.goto(`/students/${student.id}`);
      await expect(page.getByTestId("history-payment")).toContainText("Receipt to review");
      await expectNoSidewaysScroll(page);
      const link = page.getByRole("link", { name: "Open receipt" });
      if (role === "TEACHER") return expect(link).toHaveCount(0);
      await link.click();
      await expect(page).toHaveURL(`/payments/receipts/${payment.id}`);
    });
  }

  test("the Scholarship claims box follows the approval", async ({ page }) => {
    const { student, payment } = await createWaitingReceipt(tag, { claimsSponsorship: true, choice: "NEXT_COURSE" });
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await page.goto(`/students/${student.id}`);
    const lines = page.getByTestId("scholarship-claim-payment").getByRole("listitem");
    await expect(lines).toHaveText(["Receipt uploaded, waiting for review", "Not on hold: they paid"]);

    await page.goto(`/payments/receipts/${payment.id}`);
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByTestId("receipt-message")).toContainText("Receipt approved.");
    await page.goto(`/students/${student.id}`);
    await expect(lines).toHaveText(["Receipt approved", "Not on hold: they paid"]);
  });
});

test.describe("thank-you pages once the receipt is approved", () => {
  const SCHOLARSHIP = { am: "የስኮላርሺፕ ማመልከቻዎ ተቀብሏል።", en: "Your scholarship application was received." };
  const CLAIM = { am: "ስኮላርሺፕዎን እናረጋግጣለን።", en: "We'll check your scholarship." };

  for (const form of ["new", "existing"] as const) {
    for (const [name, ticks, extra] of [
      ["paid", {}, null],
      ["paid, with a scholarship application", { wantsScholarship: true }, SCHOLARSHIP],
      ...(form === "existing" ? ([["paid, with “I already have a scholarship”", { claimsSponsorship: true }, CLAIM]] as const) : []),
    ] as const) {
      test(`${form} form: ${name}`, async ({ page }) => {
        const { registration } = await createWaitingReceipt(tag, { ...ticks, paymentStatus: "APPROVED" });
        for (const lang of ["am", "en"] as const) {
          await page.goto(`/register/${form}/thanks/${registration.editToken}?lang=${lang}`);
          await expect(page.getByTestId("thanks-status-line")).toHaveText([CONFIRMED[lang], ...(extra ? [extra[lang]] : [])]);
          await expect(page.getByTestId("thanks-status-block")).toBeVisible();
          // The edit link has ended.
          await expect(page.getByTestId("edit-response")).toHaveCount(0);
          await expect(page.getByTestId("cancel-registration")).toHaveCount(0);
          await expectNoSidewaysScroll(page);
        }
      });
    }
  }
});

test("nothing is cut off at 360, 768, 1024 and 1280px", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "sets its own widths");
  test.setTimeout(90_000);
  const staff = await createTestStaff("ADMIN", { name: `Weyzero Alemnesh Gebremariam ${tag}` });
  const place = await createTermAndCourse(tag);
  const long = { name: "Gebremedhin-Woldegabriel Haileselassie", paymentStatus: "AWAITING_SCHOLARSHIP" as const };
  const { student, registration } = await createRegistration(tag, place, long);
  const waiting = await addReceipt(tag, registration);
  const reviewed = await addReceipt(tag, registration, { createdAt: new Date(Date.now() - 24 * HOUR) });
  await db.paymentSubmission.update({
    where: { id: reviewed.id },
    data: { status: "APPROVED", reviewedById: staff.id, reviewedAt: new Date() },
  });
  await signInAndWait(page, staff);

  for (const [path, testId] of [
    ["/payments", "receipt-list"],
    ["/payments/reviewed", "receipt-list"],
    [`/payments/receipts/${waiting.id}`, "receipt-page"],
    [`/students/${student.id}`, "course-history"],
  ]) {
    await page.goto(path);
    for (const width of [360, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.getByTestId(testId)).toBeVisible();
      await expectNothingCutOff(page, testId);
    }
  }
});
