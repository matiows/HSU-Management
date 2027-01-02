import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PrismaClient, type StaffRole } from "@prisma/client";
import { expect, type Locator, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Messages } from "../src/i18n";
import { addisToday } from "../src/lib/date-rules";
import { assertLocalDatabase } from "../src/lib/local-only";
import { pickedTerm } from "../src/lib/term-rules";

if (!process.env.DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");
assertLocalDatabase(process.env);

/** The one database client of a test process: a client per file runs the local database out of connections. */
export const db = new PrismaClient();
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export type TestStaff = { id: string; name: string; email: string; role: StaffRole; password: string };

/** A fresh staff account with its own sign-in, unique per test so tests can run in parallel. */
export async function createTestStaff(
  role: StaffRole,
  options: { temporary?: boolean; name?: string } = {},
): Promise<TestStaff> {
  const tag = randomUUID().slice(0, 8);
  const email = `e2e-${role.toLowerCase()}-${tag}@test.local`;
  const password = `Start${tag}9`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const staff = await db.staffUser.create({
    data: {
      name: options.name ?? `Tester ${role.toLowerCase()} ${tag}`,
      email,
      role,
      authUserId: data.user.id,
      mustChangePassword: options.temporary ?? false,
    },
  });
  return { id: staff.id, name: staff.name, email, role, password };
}

export async function findStaffByEmail(email: string) {
  return db.staffUser.findUniqueOrThrow({ where: { email } });
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function signInAndWait(page: Page, staff: TestStaff, path = "/home") {
  await signIn(page, staff.email, staff.password);
  await expect(page).toHaveURL(path);
}

/** Opens the account menu at the top right and returns it. */
export async function openAccountMenu(page: Page) {
  await page.getByRole("button", { name: /^Account menu/ }).click();
  const menu = page.getByRole("menu", { name: "Account" });
  await expect(menu).toBeVisible();
  return menu;
}

export async function signOut(page: Page) {
  const menu = await openAccountMenu(page);
  await menu.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/?reason=signed-out");
}

/** A unique tag for data one test creates, so parallel tests don't see each other's rows. */
export function testTag() {
  return randomUUID().slice(0, 6).toUpperCase();
}

const usedYears = new Set<number>();

/**
 * A Populi-shaped term label that no other test uses, in a far-off year so its dates don't
 * overlap another test's term. Only written straight to the database: the New term page offers
 * real terms only (its tests are in term-create.global.spec.ts).
 */
export function testTermLabel(tag: string, season = "Fall", number = 3) {
  let year: number;
  do year = 3000 + Math.floor(Math.random() * 6900);
  while (usedYears.has(year)); // two terms of one test had the same label once
  usedYears.add(year);
  return `${year}-${year + 1}: ${season} ${number} (e2e-${tag})`;
}

/** Courses added together at the end of the order, so they sit next to each other. */
export async function createTestCourses(courses: { tag: string; nameEn: string }[]) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtext('course_positions'))`;
    const last = (await tx.course.aggregate({ _max: { sequence: true } }))._max.sequence ?? 0;
    const created = [];
    for (const [index, { tag, nameEn }] of courses.entries()) {
      created.push(
        await tx.course.create({ data: { code: `E2E-${tag}`, nameAm: `ኮርስ ${tag}`, nameEn, sequence: last + index + 1 } }),
      );
    }
    return created;
  });
}

export async function createTestCourse(tag: string, nameEn = `Course ${tag}`) {
  const [course] = await createTestCourses([{ tag, nameEn }]);
  return course;
}

/** Year and season of a test term's label, with the months it stands for (Nov – Dec for an invented season). */
export function readTermLabel(label: string) {
  const [, academicYear, season, number] = /^(\d{4}-\d{4}): (\w+) (\d+)/.exec(label)!;
  const { firstDay, lastDay } =
    pickedTerm({ academicYear, term: `${season} ${number}` }) ?? pickedTerm({ academicYear, term: "Fall 3" })!;
  return { academicYear, season, seasonNumber: Number(number), firstDay, lastDay };
}

/** Dates of a term in the given year (1 Nov – 20 Dec), for tests where the order of terms matters. */
export const datesIn = (year: number) => ({
  startsOn: new Date(Date.UTC(year, 10, 1)),
  endsOn: new Date(Date.UTC(year, 11, 20)),
});

/** Dates of a term that is running today: started 20 days ago, 40 to go, so it can be open for 10 more days. */
export function currentDates() {
  const today = addisToday(new Date()).getTime();
  const days = (count: number) => new Date(today + count * 24 * 60 * 60 * 1000);
  return { startsOn: days(-20), endsOn: days(40) };
}

/**
 * A term (with the given courses) straight in the database. Its dates are the months of its label
 * unless given. It opens by itself only with `automatic`: then the term before it, by start date,
 * must be this test's own, so either use a far-off year or run alone (`*.global.spec.ts`).
 */
export async function createTestTerm(
  label: string,
  courseIds: string[],
  options: { opensAt?: Date; newOpensAt?: Date; existingOpensAt?: Date; automatic?: boolean; fee?: number; startsOn?: Date; endsOn?: Date } = {},
) {
  const { academicYear, season, seasonNumber, firstDay, lastDay } = readTermLabel(label);
  return db.term.create({
    data: {
      label,
      academicYear,
      season,
      seasonNumber,
      fee: options.fee ?? 1600,
      opensAt: options.opensAt,
      newOpensAt: options.newOpensAt,
      existingOpensAt: options.existingOpensAt,
      opensAutomatically: options.automatic ?? false,
      startsOn: options.startsOn ?? firstDay,
      endsOn: options.endsOn ?? lastDay,
      termCourses: { create: courseIds.map((courseId) => ({ courseId })) },
    },
  });
}

/** A student registered for a course in a term. */
export async function registerTestStudent(termId: string, courseId: string) {
  const termCourse = await db.termCourse.findUniqueOrThrow({ where: { termId_courseId: { termId, courseId } } });
  const student = await db.student.create({ data: { firstName: "E2E", lastName: "Student", source: "NEW_FORM" } });
  return db.registration.create({
    data: { studentId: student.id, termId, termCourseId: termCourse.id, choice: "NEW_STUDENT", feeAmount: 1600, amountDue: 1600 },
  });
}

/** Removes the terms, courses, bank accounts and students a test created (their audit entries stay). */
export async function removeTestData(tag: string) {
  // No closing bracket: some tests add a letter to their tag to tell their terms apart.
  const terms = await db.term.findMany({ where: { label: { contains: `(e2e-${tag}` } }, select: { id: true } });
  const courses = await db.course.findMany({ where: { code: { contains: tag } }, select: { id: true } });
  const termIds = terms.map((t) => t.id);
  const courseIds = courses.map((c) => c.id);
  const registrations = await db.registration.findMany({
    where: { OR: [{ termId: { in: termIds } }, { termCourse: { courseId: { in: courseIds } } }] },
    select: { id: true, studentId: true },
  });
  const registrationIds = registrations.map((r) => r.id);
  const studentIds = registrations.map((r) => r.studentId);
  const payments = await db.paymentSubmission.findMany({
    where: { registrationId: { in: registrationIds } },
    select: { id: true, receiptFileId: true },
  });
  const scholarshipIds = (
    await db.scholarshipApplication.findMany({
      where: { OR: [{ registrationId: { in: registrationIds } }, { studentId: { in: studentIds } }] },
      select: { id: true },
    })
  ).map((row) => row.id);

  await db.studentMessage.deleteMany({ where: { registrationId: { in: registrationIds } } });
  // Also the scholarship of a student whose registration was cancelled.
  await db.scholarshipGrant.deleteMany({ where: { OR: [{ studentId: { in: studentIds } }, { courseId: { in: courseIds } }] } });
  await db.paymentSubmission.deleteMany({ where: { id: { in: payments.map((p) => p.id) } } });
  await db.storedFile.deleteMany({ where: { id: { in: payments.map((p) => p.receiptFileId) } } });
  await db.scholarshipApplicationCourse.deleteMany({ where: { applicationId: { in: scholarshipIds } } });
  await db.scholarshipApplication.deleteMany({ where: { id: { in: scholarshipIds } } });
  await db.staffFlag.deleteMany({ where: { registrationId: { in: registrationIds } } });
  await db.registration.deleteMany({ where: { id: { in: registrationIds } } });
  await db.student.deleteMany({ where: { id: { in: studentIds } } });
  await db.termCourse.deleteMany({ where: { OR: [{ termId: { in: termIds } }, { courseId: { in: courseIds } }] } });
  await db.term.deleteMany({ where: { id: { in: termIds } } });
  await db.course.deleteMany({ where: { id: { in: courseIds } } });
  await db.bankAccount.deleteMany({ where: { bankName: { contains: tag } } });
}

export async function findTermByLabel(label: string) {
  return db.term.findUniqueOrThrow({ where: { label }, include: { termCourses: true } });
}

/** The support contacts show once, as the last thing on the page. */
export async function expectContactsOnceAtBottom(page: Page) {
  const contacts = page.getByTestId("support-contacts");
  await expect(contacts).toHaveCount(1);
  await expect(contacts).toBeVisible();
  const gap = await contacts.evaluate((el) => {
    const main = el.closest("main")!;
    const contentBottom = main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom);
    return contentBottom - el.getBoundingClientRect().bottom;
  });
  expect(Math.abs(gap)).toBeLessThanOrEqual(1);
}

/** The page fits the screen without sideways scrolling. */
export async function expectNoSidewaysScroll(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

/** Nothing inside leaves the screen or is cut by its own box, at the width the page has now. */
export async function expectNothingCut(root: Locator) {
  const cut = await root.evaluate((element) =>
    [element, ...element.querySelectorAll<HTMLElement>("*")].flatMap((el) => {
      const area = el.getBoundingClientRect();
      if (!area.width || getComputedStyle(el).position === "absolute") return [];
      const name = `${el.tagName} "${(el.textContent ?? "").trim().slice(0, 40)}"`;
      if (area.right > window.innerWidth + 0.5 || area.left < -0.5) return [`${name} sticks out of the screen`];
      if (getComputedStyle(el).overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1) return [`${name} is cut off`];
      return [];
    }),
  );
  expect(cut, `at ${root.page().viewportSize()!.width}px`).toEqual([]);
}

/** Every match is big enough to tap on a phone: at least 32px tall and wide. */
export async function expectTapArea(targets: Locator) {
  await expect(targets.first()).toBeVisible();
  for (const target of await targets.all()) {
    const box = (await target.boundingBox())!;
    const name = (await target.getAttribute("aria-label")) ?? (await target.textContent()) ?? "";
    expect(box.height, `height of "${name}"`).toBeGreaterThanOrEqual(32);
    expect(box.width, `width of "${name}"`).toBeGreaterThanOrEqual(32);
  }
}

/** For opening "Staff accounts": it lists everybody, and a full run leaves hundreds of test accounts, so it can take long. */
export const LONG_PAGE = { timeout: 15_000 };

/** The sidebar links; on phones they sit behind the menu button. */
export async function openSidebar(page: Page) {
  const menuButton = page.getByRole("button", { name: "Open menu" });
  if (await menuButton.isVisible()) await menuButton.click();
  const nav = page.getByRole("navigation", { name: "Sections" }).filter({ visible: true });
  await expect(nav).toBeVisible();
  return nav;
}

/** The field is marked as wrong (red border) and linked to its own message, which shows below it. */
export async function expectFieldError(field: Locator, message: string) {
  await expect(field).toHaveAttribute("aria-invalid", "true");
  const id = await field.getAttribute("aria-describedby");
  expect(id, "aria-describedby").toBeTruthy();
  const error = field.page().locator(`[id="${id}"]`);
  await expect(error).toBeVisible();
  await expect(error).toHaveText(message);
  await expect(error.locator('svg[data-icon="error"]'), "field error has its icon").toHaveCount(1);
  const group = (await field.getAttribute("role")) === "radiogroup";
  await expect(group ? field.getByRole("radio").first() : field).toHaveCSS("border-top-color", "rgb(180, 35, 24)");
  expect((await error.boundingBox())!.y).toBeGreaterThanOrEqual((await field.boundingBox())!.y);
}

export async function expectNoFieldError(field: Locator) {
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(field).not.toHaveAttribute("aria-describedby", /.+/);
}

/** Scrolls to the end of the page (where the buttons are), so a later check for the top means something. */
export async function scrollToEnd(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
}

export async function expectAtTop(page: Page) {
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
}

/**
 * On a payment step with no receipt yet: upload one, replace it, remove it.
 * The browser's file control shows only while there is no uploaded receipt.
 */
export async function expectReceiptReplaceAndRemove(page: Page, copy: Messages["newForm"]["courseStep"]) {
  const sample = join(__dirname, "../tests/fixtures/sample.jpg");
  const control = page.getByTestId("receipt-input");
  const ready = page.getByTestId("receipt-ready");
  const replace = page.getByTestId("receipt-replace");
  await expect(control).toBeVisible();
  await expect(page.getByText(copy.receiptHint)).toBeVisible();
  await expect(ready).toHaveCount(0);

  await control.setInputFiles(sample);
  await expect(ready.locator("p")).toHaveText(`${copy.receiptReady} (sample.jpg)`, { timeout: 15_000 });
  await expect(control).toBeHidden();
  await expect(page.getByText(copy.receiptHint)).toBeHidden();
  await expect(replace).toHaveText(copy.receiptReplace);
  await expectNoSidewaysScroll(page);

  // A replacement that isn't allowed says why and keeps the first receipt.
  let chooser = page.waitForEvent("filechooser");
  await replace.click();
  await (await chooser).setFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") });
  await expect(page.getByTestId("receipt-error")).toBeVisible();
  await expect(ready).toContainText("(sample.jpg)");
  await expect(control).toBeHidden();

  chooser = page.waitForEvent("filechooser");
  await replace.click();
  await (await chooser).setFiles({ name: "second.jpg", mimeType: "image/jpeg", buffer: readFileSync(sample) });
  await expect(ready).toContainText("(second.jpg)", { timeout: 15_000 });
  await expect(page.getByTestId("receipt-error")).toHaveCount(0);
  await expect(control).toBeHidden();

  await page.getByTestId("receipt-remove").click();
  await expect(ready).toHaveCount(0);
  await expect(control).toBeVisible();
}

/** The wording of the thank-you pages, spelled out so a wrong text in src/i18n fails. */
export const THANKS_COPY = {
  am: {
    editHeading: "ምዝገባዎን ያስተካክሉ",
    close: "ዝጋ",
    term: "ተርም",
    keep: "አይ፣ ይቆይ",
    cancelled: "ምዝገባዎ ተሰርዟል።",
    thankYou: "እናመሰግናለን",
    receiptPending: "ደረሰኝዎ ለግምገማ በመጠባበቅ ላይ ነው።",
  },
  en: {
    editHeading: "Edit your registration",
    close: "Close",
    term: "Term",
    keep: "Keep it",
    cancelled: "Your registration was cancelled.",
    thankYou: "Thank you",
    receiptPending: "Your receipt is pending review.",
  },
} as const;

/** The status line sits in a highlighted block; Edit and Cancel are at least 8px apart. */
export async function expectThanksLayout(page: Page, status: string) {
  const block = page.getByTestId("thanks-status-block");
  await expect(block).toHaveText(status);
  await expect(block).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(block).toHaveCSS("border-top-width", "1px");
  const edit = (await page.getByTestId("edit-response").boundingBox())!;
  const cancel = (await page.getByTestId("cancel-registration").boundingBox())!;
  const across = Math.max(cancel.x - (edit.x + edit.width), edit.x - (cancel.x + cancel.width));
  const down = Math.max(cancel.y - (edit.y + edit.height), edit.y - (cancel.y + cancel.height));
  expect(Math.max(across, down)).toBeGreaterThanOrEqual(8);
  await expectNoSidewaysScroll(page);
}

/** The keep button closes the popup and keeps the registration; then cancel for real and check the cancelled page. */
export async function keepThenCancel(page: Page, lang: "am" | "en", back: { name: string; href: string }) {
  const copy = THANKS_COPY[lang];
  await page.getByTestId("cancel-registration").click();
  const popup = page.getByRole("dialog");
  await popup.getByRole("button", { name: copy.keep, exact: true }).click();
  await expect(popup).toBeHidden();
  await expect(page.getByTestId("thanks-summary")).toBeVisible();

  await page.getByTestId("cancel-registration").click();
  await popup.getByTestId("confirm-cancel").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(copy.cancelled);
  await expect(page.getByRole("main")).not.toContainText(copy.thankYou);
  const link = page.getByRole("link", { name: back.name, exact: true });
  await expect(link).toHaveAttribute("href", back.href);
  const contacts = page.getByTestId("support-contacts");
  expect((await contacts.boundingBox())!.y).toBeGreaterThan((await link.boundingBox())!.y);
  await expectNoSidewaysScroll(page);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`${back.href}$`));
}

/** The day / month / year dropdowns of a staff date (decisions → D19), found by the date's label. */
export function dateField(scope: Page | Locator, label: string) {
  const group = scope.getByRole("group", { name: label, exact: true });
  const part = (name: string) => group.getByRole("combobox", { name, exact: true });
  return { group, day: part("Day"), month: part("Month"), year: part("Year") };
}

/** Picks a date (`YYYY-MM-DD`, or "" to clear it) in the staff date dropdowns. */
export async function pickDate(scope: Page | Locator, label: string, iso: string) {
  const field = dateField(scope, label);
  if (!iso) return pickOption(field.day, "");
  const [year, month, day] = iso.split("-");
  await pickOption(field.day, day);
  await pickOption(field.month, month);
  await pickOption(field.year, year);
}

/** The staff date dropdowns show this date (`YYYY-MM-DD`, or "" for none). */
export async function expectDate(scope: Page | Locator, label: string, iso: string) {
  const field = dateField(scope, label);
  const [year = "", month = "", day = ""] = iso ? iso.split("-") : [];
  await expectPicked(field.day, day);
  await expectPicked(field.month, month);
  await expectPicked(field.year, year);
}

/** The text of every choice in a dropdown's list (opened, read, closed again). */
export async function dropdownChoices(box: Locator) {
  const list = await openDropdown(box);
  const texts = await list.getByRole("option").allTextContents();
  await box.page().keyboard.press("Escape");
  await expect(list).toBeHidden();
  return texts;
}

/**
 * Measures the dropdown boxes inside `scope`: each shows its whole text (nothing cut off by
 * the box) and no box covers another. Checking the value alone misses both.
 */
export async function expectBoxesFit(scope: Locator) {
  const problems = await scope.evaluate((root) => {
    const found: string[] = [];
    const boxes = [...root.querySelectorAll<HTMLElement>("[data-dropdown]")].filter((box) => box.offsetParent);
    const rects = boxes.map((box) => box.getBoundingClientRect());
    const name = (box: HTMLElement) => `${box.getAttribute("aria-label") ?? box.dataset.dropdown}`;
    boxes.forEach((box, i) => {
      const text = box.querySelector("span")!;
      if (text.scrollWidth > text.clientWidth + 0.5) found.push(`${name(box)}: "${text.textContent}" is cut off`);
      if (text.getBoundingClientRect().right > rects[i].right + 0.5) found.push(`${name(box)}: text sticks out`);
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [rects[i], rects[j]];
        const cover = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
        if (cover) found.push(`${name(box)} covers ${name(boxes[j])}`);
      }
    });
    return found;
  });
  expect(problems).toEqual([]);
}

/** The widths every date is checked at: phone, the narrowest staff panels (next to the sidebar), desktop. */
export const CHECK_WIDTHS = [360, 640, 768, 900, 1024, 1280];

/**
 * The message is on screen without scrolling (not under the top bar, not below the fold) and
 * beside the button that was pressed: at most `maxGap` px of space between them, up or down
 * (row messages sit under the whole row, so a tall row may pass a bigger gap).
 */
export async function expectBeside(message: Locator, button: Locator, maxGap = 48) {
  await expect(message).toBeVisible();
  // Both read at the same moment, retried while the page settles after the action: it may build the button anew.
  let gap = Infinity;
  const measure = async () => {
    const pressed = await button.elementHandle();
    const measured = await message.evaluate((el, other) => {
      const box = el.getBoundingClientRect();
      const btn = (other as Element).getBoundingClientRect();
      const bar = document.querySelector("header")!.getBoundingClientRect().bottom;
      return {
        buttonGone: !(other as Element).isConnected,
        underBar: box.top < bar - 0.5,
        belowScreen: box.bottom > window.innerHeight + 0.5,
        gap: Math.max(0, box.top - btn.bottom, btn.top - box.bottom),
      };
    }, pressed);
    gap = measured.gap;
    return measured;
  };
  await expect
    .poll(measure, { message: "message is on screen and beside the button", timeout: 3000 })
    .toMatchObject({ buttonGone: false, underBar: false, belowScreen: false });
  expect(gap, "message is beside the button").toBeLessThanOrEqual(maxGap);
}

/** One of the four message types, with its own icon, so colour is never the only signal. */
export async function expectMessageType(message: Locator, type: "info" | "success" | "warning" | "error") {
  await expect(message).toHaveAttribute("data-type", type);
  await expect(message.locator(`svg[data-icon="${type}"]`)).toHaveCount(1);
}

/** One of our own dropdowns, found by the name of the field it sends. */
export function dropdown(scope: Page | Locator, name: string) {
  return scope.locator(`[data-dropdown="${name}"]`);
}

/** Opens a dropdown and returns its list. */
export async function openDropdown(box: Locator) {
  // Dropdowns opened earlier keep their closed list in the page, hidden.
  const list = box.page().getByTestId("dropdown-list").filter({ visible: true });
  // Retried: a click before the page is interactive does nothing.
  await expect(async () => {
    if ((await box.getAttribute("aria-expanded")) !== "true") await box.click();
    await expect(list).toBeVisible({ timeout: 1000 });
  }).toPass();
  return list;
}

/** Picks a choice by its value ("" for a blank choice such as "Any status"), like a person: open, then click. */
export async function pickOption(box: Locator, value: string) {
  const list = await openDropdown(box);
  await list.locator(`[role="option"][data-value="${value}"]`).click();
  await expect(list).toBeHidden();
  await expectPicked(box, value);
}

export async function expectPicked(box: Locator, value: string) {
  await expect(box).toHaveAttribute("data-value", value);
}

/** The page's top bar (student BrandBar or staff StaffBar). */
export function topBar(page: Page) {
  return page.locator("body header").first();
}

/**
 * The top bar stays put: it sticks to the top while the page scrolls, and pulling past the
 * top or bottom of the page does nothing (no Apple bounce, no empty space). The bounce itself
 * can't be seen in a test; this checks the setting that turns it off.
 */
export async function expectFixedBar(page: Page) {
  const bar = topBar(page);
  await expect(bar).toBeVisible();
  await expect(bar).toHaveCSS("position", "sticky");
  await expect(bar).toHaveCSS("top", "0px");
  for (const element of ["html", "body"]) {
    await expect(page.locator(element)).toHaveCSS("overscroll-behavior-y", "none");
  }
  await scrollToEnd(page);
  await expect.poll(() => bar.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** The focused field's label is on screen and not hidden under the fixed top bar. */
export async function expectFocusedLabelBelowBar(page: Page) {
  const barBottom = await topBar(page).evaluate((el) => el.getBoundingClientRect().bottom);
  const label = await page.evaluate(() => {
    const focused = document.activeElement as HTMLElement | null;
    const owner = (focused?.closest("[aria-labelledby]") ?? focused) as HTMLElement | null;
    const labelledBy = owner?.getAttribute("aria-labelledby");
    const label =
      (focused as HTMLInputElement | null)?.labels?.[0] ?? (labelledBy ? document.getElementById(labelledBy) : null);
    if (!label) return null;
    const box = label.getBoundingClientRect();
    return { top: box.top, bottom: box.bottom, height: window.innerHeight };
  });
  expect(label, "focused field has a label").not.toBeNull();
  expect(label!.top, "label top vs bar bottom").toBeGreaterThanOrEqual(barBottom - 0.5);
  expect(label!.bottom).toBeLessThanOrEqual(label!.height);
}

/** While a popup or the phone menu is open, the page behind it can't scroll. */
export async function expectPageBehindLocked(page: Page) {
  await expect(page.locator("html")).toHaveCSS("overflow-y", "hidden");
  const before = await page.evaluate(() => window.scrollY);
  await page.mouse.move(5, 300);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
}

/** Course history: press "Save N results", then confirm in its popup. */
export async function saveResults(page: Page, count = 1) {
  const name = `Save ${count} result${count === 1 ? "" : "s"}`;
  await page.getByTestId("save-results-form").getByRole("button", { name }).click();
  await page.getByRole("dialog", { name: `${name}?` }).getByRole("button", { name }).click();
}

/** Student directory: on phones the dropdowns are folded behind the Filters button. */
export async function openFilters(page: Page) {
  const status = dropdown(page, "status");
  const toggle = page.getByRole("button", { name: /^Filters/ });
  if (!(await toggle.isVisible())) return;
  // Retried: a tap before the page is interactive does nothing.
  await expect(async () => {
    if (!(await status.isVisible())) await toggle.click();
    await expect(status).toBeVisible({ timeout: 500 });
  }).toPass();
}

/** Changes one filter dropdown and waits for the address to follow, without clicking Apply. */
export async function chooseFilter(page: Page, name: "status" | "courseId" | "termId" | "result", value: string) {
  await openFilters(page);
  // By name: the batch bar has its own result dropdown.
  const box = dropdown(page.locator('form[method="get"]'), name);
  await expect(async () => {
    await pickOption(box, value);
    await expect(page).toHaveURL((url) => (url.searchParams.get(name) ?? "") === value, { timeout: 2000 });
  }).toPass();
  await expectPicked(box, value);
}
