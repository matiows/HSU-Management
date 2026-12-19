import { expect, test, type Page } from "@playwright/test";
import { addisInputs } from "../src/lib/catalog-rules";
import { addisYear } from "../src/lib/date-rules";
import {
  createTestCourse,
  createTestCourses,
  createTestStaff,
  createTestTerm,
  CHECK_WIDTHS,
  dateField,
  dropdown,
  dropdownChoices,
  expectBoxesFit,
  expectDate,
  expectNoSidewaysScroll,
  expectPicked,
  expectTapArea,
  findTermByLabel,
  openSidebar,
  pickDate,
  pickOption,
  registerTestStudent,
  removeTestData,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";

const NO_ACCESS = "You don't have access to this page.";
const PAGES = ["/terms-courses", "/terms-courses/courses", "/terms-courses/payment", "/terms-courses/contacts", "/terms-courses/terms/new"];

let tag: string;

test.beforeEach(() => {
  tag = testTag();
});

test.afterEach(async () => {
  await removeTestData(tag);
});

async function signInAdmin(page: Page, path?: string) {
  await signInAndWait(page, await createTestStaff("ADMIN"));
  if (path) await page.goto(path);
}

/** Other tests may have terms open at the same time; continue past that warning. */
async function continuePastOverlap(page: Page, button: "Open anyway" | "Save anyway") {
  const success = page.getByTestId("form-success");
  const warning = page.getByTestId("form-warning");
  await expect(success.or(warning).first()).toBeVisible();
  if (await warning.isVisible()) {
    await warning.getByRole("button", { name: button }).click();
    await expect(success).toBeVisible();
  }
}

test.describe("who can use Terms and courses", () => {
  for (const role of ["TEACHER", "ASSISTANT"] as const) {
    test(`${role} has no link and sees "no access" on every page`, async ({ page }) => {
      await signInAndWait(page, await createTestStaff(role));
      const nav = await openSidebar(page);
      await expect(nav.getByTestId("nav-termsCourses")).toHaveCount(0);
      for (const path of PAGES) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(NO_ACCESS);
      }
    });
  }

  test("an Admin opens it from the sidebar and moves between the four tabs", async ({ page }) => {
    await signInAdmin(page);
    let nav = await openSidebar(page);
    await nav.getByRole("link", { name: "Terms and courses" }).click();
    await expect(page).toHaveURL("/terms-courses");
    const tabs = page.getByRole("navigation", { name: "Terms and courses" });
    await expect(tabs.getByRole("link")).toHaveText(["Terms", "Courses", "Payment", "Contacts"]);
    await expect(tabs.getByRole("link", { name: "Terms" })).toHaveAttribute("aria-current", "page");

    for (const [name, path] of [
      ["Courses", "/terms-courses/courses"],
      ["Payment", "/terms-courses/payment"],
      ["Contacts", "/terms-courses/contacts"],
      ["Terms", "/terms-courses"],
    ]) {
      await tabs.getByRole("link", { name }).click();
      await expect(page).toHaveURL(path);
      await expect(tabs.getByRole("link", { name })).toHaveAttribute("aria-current", "page");
    }
    nav = await openSidebar(page);
    await expect(nav.getByRole("link", { name: "Terms and courses" })).toHaveAttribute("aria-current", "page");
  });

  test("every page fits a small phone without sideways scrolling", async ({ page }) => {
    const course = await createTestCourse(tag);
    const term = await createTestTerm(testTermLabel(tag), [course.id]);
    await signInAdmin(page);
    for (const path of [...PAGES, `/terms-courses/terms/${term.id}`]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoSidewaysScroll(page);
    }
  });
});

test.describe("courses", () => {
  const rowsFor = (page: Page) => page.getByTestId("course-row").filter({ hasText: tag });

  test("adds a course in capitals and edits its names", async ({ page }) => {
    await signInAdmin(page, "/terms-courses/courses");
    await page.getByRole("button", { name: "Add course" }).click();
    const add = page.getByRole("dialog", { name: "Add course" });
    await add.getByLabel("Code").fill(`e2e-${tag.toLowerCase()}`);
    await add.getByLabel("Amharic name").fill("ሥነ ምግባር");
    await add.getByLabel("English name").fill(`Ethics ${tag}`);
    await add.getByRole("button", { name: "Add course" }).click();
    await expect(add).toBeHidden();
    await expect(rowsFor(page)).toHaveCount(1);
    await expect(rowsFor(page)).toContainText(`E2E-${tag}`);
    await expect(rowsFor(page)).toContainText("Active");

    await page.getByRole("button", { name: `Edit Ethics ${tag}` }).click();
    const edit = page.getByRole("dialog", { name: `Edit Ethics ${tag}` });
    await edit.getByLabel("English name").fill(`Moral theology ${tag}`);
    await edit.getByRole("button", { name: "Save changes" }).click();
    await expect(edit).toBeHidden();
    await expect(rowsFor(page)).toContainText(`Moral theology ${tag}`);
  });

  test("refuses a code that isn't capital letters, digits and hyphens", async ({ page }) => {
    await signInAdmin(page, "/terms-courses/courses");
    await page.getByRole("button", { name: "Add course" }).click();
    const add = page.getByRole("dialog", { name: "Add course" });
    await add.getByLabel("Code").fill(`E2E ${tag}`);
    await add.getByLabel("Amharic name").fill("ሀ");
    await add.getByLabel("English name").fill(`Bad ${tag}`);
    await add.getByRole("button", { name: "Add course" }).click();
    await expect(add.getByTestId("form-error")).toContainText("capital letters, digits and hyphens");
  });

  test("the code locks once a student has registered; names stay editable", async ({ page }) => {
    const course = await createTestCourse(tag, `Locked ${tag}`);
    const term = await createTestTerm(testTermLabel(tag), [course.id]);
    await registerTestStudent(term.id, course.id);
    await signInAdmin(page, "/terms-courses/courses");
    await expect(rowsFor(page).getByLabel("Code locked: students have registered")).toBeVisible();
    await page.getByRole("button", { name: `Edit Locked ${tag}` }).click();
    const edit = page.getByRole("dialog", { name: `Edit Locked ${tag}` });
    await expect(edit.getByLabel("Code")).toBeDisabled();
    await expect(edit).toContainText("Locked: students have registered for this course.");
    await expect(edit.getByLabel("English name")).toBeEnabled();
  });

  test("moves courses up and down", async ({ page }) => {
    await createTestCourses([
      { tag: `${tag}A`, nameEn: `First ${tag}` },
      { tag: `${tag}B`, nameEn: `Second ${tag}` },
    ]);
    await signInAdmin(page, "/terms-courses/courses");
    await page.getByRole("button", { name: `Move Second ${tag} up` }).click();
    await expect(rowsFor(page)).toHaveText([new RegExp(`Second ${tag}`), new RegExp(`First ${tag}`)]);
    await page.getByRole("button", { name: `Move Second ${tag} down` }).click();
    await expect(rowsFor(page)).toHaveText([new RegExp(`First ${tag}`), new RegExp(`Second ${tag}`)]);
  });

  test("on phones the arrows, Edit and Retire are easy to tap, and Edit is as wide as Retire", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout only");
    await createTestCourses([
      { tag: `${tag}A`, nameEn: `First ${tag}` },
      { tag: `${tag}B`, nameEn: `Second ${tag}` },
    ]);
    await signInAdmin(page, "/terms-courses/courses");
    await expect(rowsFor(page)).toHaveCount(2);
    for (const row of await rowsFor(page).all()) {
      await expect(row.getByRole("button")).toHaveCount(4);
      await expectTapArea(row.getByRole("button"));
      const edit = (await row.getByRole("button", { name: /^Edit / }).boundingBox())!;
      const retire = (await row.getByRole("button", { name: /^Retire / }).boundingBox())!;
      expect(edit.width).toBe(retire.width);
      expect(edit.height).toBe(retire.height);
    }
    await expectNoSidewaysScroll(page);
  });

  test("a retired course isn't offered for new terms until it's brought back", async ({ page }) => {
    await createTestCourse(tag, `Retiring ${tag}`);
    await signInAdmin(page, "/terms-courses/courses");
    await page.getByRole("button", { name: `Retire Retiring ${tag}` }).click();
    await expect(rowsFor(page)).toContainText("Retired");
    await page.goto("/terms-courses/terms/new");
    await expect(page.getByRole("checkbox", { name: new RegExp(`Retiring ${tag}`) })).toHaveCount(0);

    await page.goto("/terms-courses/courses");
    await page.getByRole("button", { name: `Bring back Retiring ${tag}` }).click();
    await expect(rowsFor(page)).toContainText("Active");
    await page.goto("/terms-courses/terms/new");
    await expect(page.getByRole("checkbox", { name: new RegExp(`Retiring ${tag}`) })).toBeChecked();
  });
});

test.describe("terms", () => {
  test("creates a term from a pasted Populi label, with every active course ticked", async ({ page }) => {
    const course = await createTestCourse(tag, `Ticked ${tag}`);
    const label = testTermLabel(tag);
    await signInAdmin(page, "/terms-courses");
    await page.getByRole("link", { name: "New term" }).click();
    await expect(page).toHaveURL("/terms-courses/terms/new");

    await page.getByLabel("Term label (paste from Populi)").fill(label);
    await expect(page.getByTestId("label-preview")).toHaveText(`Year ${label.slice(0, 9)} · Season Fall · Number 3`);
    await expect(page.getByLabel("Fee (birr)")).toHaveValue(/^\d+$/);
    await expect(page.getByRole("checkbox", { name: new RegExp(`Ticked ${tag}`) })).toBeChecked();
    // Other tests retire their own courses meanwhile; keep only this test's course.
    for (const other of await page.locator("label").filter({ has: page.getByRole("checkbox") }).filter({ hasNotText: tag }).all()) {
      await other.getByRole("checkbox").uncheck();
    }
    await pickDate(page, "Start date (optional)", "2026-11-02");
    await page.getByLabel("Fee (birr)").fill("1650");
    await page.getByRole("button", { name: "Create term" }).click();

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(label);
    await expect(page).toHaveURL(new RegExp(`/terms-courses/terms/${(await findTermByLabel(label)).id}$`));
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Terms and courses");
    await expect(page.getByTestId("term-status")).toHaveText("Closed");
    const saved = await findTermByLabel(label);
    expect(saved).toMatchObject({ fee: 1650, season: "Fall", seasonNumber: 3, startsOn: new Date("2026-11-02T00:00:00Z") });
    expect(saved.termCourses.map((tc) => tc.courseId)).toEqual([course.id]);
    await page.reload();
    await expectDate(page, "Start date (optional)", "2026-11-02");
    await expectDate(page, "End date (optional)", "");

    await page.goto("/terms-courses");
    await expect(page.getByTestId("term-row").filter({ hasText: label })).toContainText("Closed");
  });

  test("refuses a label that isn't Populi's shape, or one that already exists", async ({ page }) => {
    const existing = testTermLabel(tag);
    await createTestTerm(existing, []);
    await signInAdmin(page, "/terms-courses/terms/new");
    const labelField = page.getByLabel("Term label (paste from Populi)");
    await labelField.fill("Backup");
    await expect(page.getByText("doesn't look like a Populi term label")).toBeVisible();
    await page.getByRole("button", { name: "Create term" }).click();
    await expect(page.getByTestId("form-error")).toContainText("doesn't look like a Populi term label");

    await labelField.fill(existing);
    await page.getByRole("button", { name: "Create term" }).click();
    await expect(page.getByTestId("form-error")).toHaveText("A term with this label already exists.");
  });

  test("before anyone registers, the label can change and the term can be deleted", async ({ page }) => {
    const course = await createTestCourse(tag);
    const term = await createTestTerm(testTermLabel(tag), [course.id]);
    const renamed = testTermLabel(tag, "Spring", 1);
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);
    await page.getByLabel("Term label (paste from Populi)").fill(renamed);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Changes saved.")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(renamed);

    await page.getByRole("button", { name: "Delete term" }).click();
    await page.getByRole("dialog", { name: `Delete ${renamed}?` }).getByRole("button", { name: "Delete term" }).click();
    await expect(page).toHaveURL("/terms-courses");
    await expect(page.getByTestId("term-row").filter({ hasText: renamed })).toHaveCount(0);
  });

  test("after a registration, the label and delete are locked; fee and dates still change", async ({ page }) => {
    const course = await createTestCourse(tag, `Registered ${tag}`);
    const label = testTermLabel(tag);
    const term = await createTestTerm(label, [course.id]);
    await registerTestStudent(term.id, course.id);
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);

    await expect(page.getByLabel("Term label (paste from Populi)")).toBeDisabled();
    await expect(page.getByText("Locked: students have registered in this term.")).toBeVisible();
    await expect(page.getByText("This term can't be deleted: students have registered in it.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete term" })).toHaveCount(0);
    const registeredBox = page.getByRole("checkbox", { name: new RegExp(`Registered ${tag}`) });
    await expect(registeredBox).toBeDisabled();
    await expect(registeredBox).toBeChecked();

    await page.getByLabel("Fee (birr)").fill("1750");
    await pickDate(page, "End date (optional)", "2026-12-27");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Changes saved.")).toBeVisible();
    await expectDate(page, "End date (optional)", "2026-12-27");
    expect(await findTermByLabel(label)).toMatchObject({ fee: 1750, endsOn: new Date("2026-12-27T00:00:00Z") });
    await page.reload();
    await expectDate(page, "End date (optional)", "2026-12-27");
  });
});

test.describe("term date dropdowns", () => {
  test("day, month by name and year; years 2024 to this year + 2", async ({ page }) => {
    await signInAdmin(page, "/terms-courses/terms/new");
    await expect(page.locator('input[type="date"]')).toHaveCount(0);
    await expect(page.locator("select")).toHaveCount(0);
    const start = dateField(page, "Start date (optional)");
    expect(await dropdownChoices(start.day)).toEqual(["Day", ...Array.from({ length: 31 }, (_, i) => String(i + 1))]);
    expect(await dropdownChoices(start.month)).toEqual([
      "Month", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ]);
    const thisYear = addisYear(new Date());
    const years = Array.from({ length: thisYear + 3 - 2024 }, (_, i) => String(2024 + i));
    expect(await dropdownChoices(start.year)).toEqual(["Year", ...years]);
    await expectNoSidewaysScroll(page);
  });

  test("a day the month doesn't have, or a half-picked date, is refused under the date", async ({ page }) => {
    const label = testTermLabel(tag);
    await signInAdmin(page, "/terms-courses/terms/new");
    await page.getByLabel("Term label (paste from Populi)").fill(label);
    for (const other of await page.locator("label").filter({ has: page.getByRole("checkbox") }).all()) {
      await other.getByRole("checkbox").uncheck();
    }
    const start = dateField(page, "Start date (optional)");
    const end = dateField(page, "End date (optional)");
    await pickDate(page, "Start date (optional)", "2027-02-31");
    await expect(start.group.getByTestId("date-problem")).toHaveText("31 Feb 2027 isn't a real date.");
    await page.getByRole("button", { name: "Create term" }).click();
    await expect(page).toHaveURL("/terms-courses/terms/new");

    await pickOption(start.day, "28");
    await expect(start.group.getByTestId("date-problem")).toHaveCount(0);
    await pickOption(end.day, "30");
    await expect(end.group.getByTestId("date-problem")).toHaveCount(0);
    await page.getByRole("button", { name: "Create term" }).click();
    await expect(end.group.getByTestId("date-problem")).toHaveText("Pick the day, month and year.");
    await expect(page).toHaveURL("/terms-courses/terms/new");
    expect(await findTermByLabel(label).catch(() => null)).toBeNull();

    await pickOption(end.month, "04");
    await pickOption(end.year, "2027");
    await page.getByRole("button", { name: "Create term" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(label);
    expect(await findTermByLabel(label)).toMatchObject({
      startsOn: new Date("2027-02-28T00:00:00Z"),
      endsOn: new Date("2027-04-30T00:00:00Z"),
    });
    await page.reload();
    await expectDate(page, "Start date (optional)", "2027-02-28");
    await expectDate(page, "End date (optional)", "2027-04-30");
    await expect(start.month).toHaveText("Feb");
  });

  test("the blank choice clears a saved date; a saved year outside the range is kept", async ({ page }) => {
    const term = await createTestTerm(testTermLabel(tag), [], {
      startsOn: new Date("2102-11-01T00:00:00Z"),
      endsOn: new Date("2102-12-20T00:00:00Z"),
    });
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);
    await expectDate(page, "Start date (optional)", "2102-11-01");
    await expectDate(page, "End date (optional)", "2102-12-20");

    await pickOption(dateField(page, "End date (optional)").year, "");
    await expectDate(page, "End date (optional)", "");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Changes saved.")).toBeVisible();
    expect(await findTermByLabel(term.label)).toMatchObject({ startsOn: new Date("2102-11-01T00:00:00Z"), endsOn: null });
    await page.reload();
    await expectDate(page, "Start date (optional)", "2102-11-01");
    await expectDate(page, "End date (optional)", "");
    await expectNoSidewaysScroll(page);
  });
});

test.describe("terms list", () => {
  test("shows open terms first and no dash under a term without dates", async ({ page }) => {
    const course = await createTestCourse(tag);
    const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
    const term = (year: number, window = {}) =>
      createTestTerm(`${year}-${year + 1}: Fall 3 (e2e-${tag})`, [course.id], window);
    const oldest = await term(2101);
    const dated = await term(2102, { startsOn: day("2102-11-01") });
    const scheduled = await term(2100, { opensAt: day("2099-12-01") });
    const open = await term(2099, { opensAt: new Date(Date.now() - 60_000) });

    await signInAdmin(page, "/terms-courses");
    const rows = page.getByTestId("term-row").filter({ hasText: tag });
    await expect(rows).toHaveText([open, scheduled, dated, oldest].map((t) => new RegExp(`^${t.label.slice(0, 9)}`)));
    await expect(rows.nth(2)).toContainText("1 Nov 2102 – …");
    for (const undated of [rows.nth(0), rows.nth(1), rows.nth(3)]) {
      await expect(undated.getByTestId("term-dates")).toHaveCount(0);
      await expect(undated).not.toContainText("—");
    }
    await expectNoSidewaysScroll(page);
  });
});

/** Where the label, date boxes and time boxes of an Opens / Closes row sit. */
async function timeRowLayout(page: Page, label: "Opens" | "Closes") {
  const row = page.getByRole("group", { name: label, exact: true });
  return row.evaluate((el) => {
    const box = (e: Element) => e.getBoundingClientRect();
    const name = el.querySelector("[data-testid=time-row-label]")!;
    const date = [...el.querySelectorAll("[data-date-boxes] [data-dropdown]")].map(box);
    const time = [...el.querySelectorAll("[data-time] [data-dropdown]")].map(box);
    const middle = (r: DOMRect) => r.top + r.height / 2;
    return {
      labelMiddle: middle(box(name)),
      dateTops: date.map((r) => r.top),
      dateMiddle: middle(date[0]),
      dateBottom: date[0].bottom,
      dateLeft: date[0].left,
      dateRight: date[2].right,
      timeTops: time.map((r) => r.top),
      timeLeft: time[0].left,
      // Room needed for one line: label, the narrowest whole date (15rem), the time, and the gaps.
      needed: box(name).width + 8 + 240 + 8 + box(el.querySelector("[data-time]")!).width,
      room: box(el).width,
    };
  });
}

test.describe("date and time boxes fit", () => {
  test.skip(({ isMobile }) => isMobile, "Checks every width itself, from 360px up.");

  test("new term: start and end dates are fully readable at every width", async ({ page }) => {
    await signInAdmin(page, "/terms-courses/terms/new");
    const dates = page.locator("main");
    await pickDate(page, "End date (optional)", "2026-05-31");
    for (const width of CHECK_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      // Start stays blank ("Day", "Month", "Year"), End is filled: both must fit.
      await expectBoxesFit(dates);
      await expectNoSidewaysScroll(page);
    }
  });

  test("term page: dates, and Opens / Closes on one line, time below only when there's no room", async ({ page }) => {
    const course = await createTestCourse(tag);
    const term = await createTestTerm(testTermLabel(tag), [course.id], {
      startsOn: new Date("2026-09-30T00:00:00Z"),
      endsOn: new Date("2026-12-31T00:00:00Z"),
    });
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);
    await expect(page.locator("select")).toHaveCount(0);
    await pickDate(page, "Opening date", "2028-05-28");
    await pickOption(page.getByRole("combobox", { name: "Opening hour" }), "12");
    await pickOption(page.getByRole("combobox", { name: "Opening minutes" }), "45");
    await pickOption(page.getByRole("combobox", { name: "Opening AM or PM" }), "PM");
    // Closes stays blank: its placeholders must fit too.

    for (const width of CHECK_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await expectBoxesFit(page.locator("main"));
      await expectNoSidewaysScroll(page);
      for (const label of ["Opens", "Closes"] as const) {
        const row = await timeRowLayout(page, label);
        const where = `${label} at ${width}px`;
        // The three date boxes always share a line, and the label sits level with them.
        for (const top of row.dateTops) expect(top, where).toBeCloseTo(row.dateTops[0], 0);
        expect(row.labelMiddle, where).toBeCloseTo(row.dateMiddle, 0);
        for (const top of row.timeTops) expect(top, where).toBeCloseTo(row.timeTops[0], 0);
        const oneLine = Math.abs(row.timeTops[0] - row.dateTops[0]) < 1;
        if (width === 1280) expect(oneLine, `${where}: one line`).toBe(true);
        // Moved down only when it can't fit beside the date: then it starts under the date.
        if (!oneLine) {
          expect(row.room, `${where}: room`).toBeLessThan(row.needed);
          expect(row.timeTops[0], where).toBeGreaterThan(row.dateBottom);
          expect(row.timeLeft, where).toBeCloseTo(row.dateLeft, 0);
        }
      }
    }
  });
});

test.describe("opening registration", () => {
  test("Open now opens the term; Close now closes it", async ({ page }) => {
    const course = await createTestCourse(tag);
    const term = await createTestTerm(testTermLabel(tag), [course.id]);
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);
    await page.getByRole("button", { name: "Open now" }).click();
    await continuePastOverlap(page, "Open anyway");
    await expect(page.getByTestId("term-status")).toHaveText("Open");
    const opened = addisInputs((await findTermByLabel(term.label)).opensAt);
    await expectDate(page, "Opening date", opened.date);
    await expectPicked(dropdown(page, "opensMinute"), opened.minute);
    await page.getByRole("button", { name: "Close now" }).click();
    await expect(page.getByTestId("term-status")).toHaveText("Closed");
  });

  test("schedules opening and closing times in Addis Ababa time, on the 12-hour clock", async ({ page }) => {
    const course = await createTestCourse(tag);
    const term = await createTestTerm(testTermLabel(tag), [course.id]);
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);
    await expect(page.getByText("All times are Addis Ababa time.")).toBeVisible();
    await pickDate(page, "Opening date", "2028-12-15");
    await pickOption(page.getByRole("combobox", { name: "Opening hour" }), "9");
    await pickOption(page.getByRole("combobox", { name: "Opening minutes" }), "15");
    await pickOption(page.getByRole("combobox", { name: "Opening AM or PM" }), "AM");
    await pickDate(page, "Closing date", "2028-12-31");
    await pickOption(page.getByRole("combobox", { name: "Closing hour" }), "6");
    await pickOption(page.getByRole("combobox", { name: "Closing minutes" }), "00");
    await pickOption(page.getByRole("combobox", { name: "Closing AM or PM" }), "PM");
    await page.getByRole("button", { name: "Save schedule" }).click();
    await continuePastOverlap(page, "Save anyway");
    await expect(page.getByTestId("term-status")).toHaveText("Opens on 15 Dec 2028, 9:15 AM, closes 31 Dec 2028, 6:00 PM");
    const saved = await findTermByLabel(term.label);
    expect(saved.opensAt).toEqual(new Date("2028-12-15T06:15:00Z"));
    expect(saved.closesAt).toEqual(new Date("2028-12-31T15:00:00Z"));
    await expectPicked(dropdown(page, "opensMinute"), "15");
    await expectPicked(dropdown(page, "closesPeriod"), "PM");
    await page.reload();
    await expectDate(page, "Opening date", "2028-12-15");
    await expectDate(page, "Closing date", "2028-12-31");
    await expectPicked(dropdown(page, "opensHour"), "9");

    // The blank choice clears the closing date: registration then stays open until closed.
    await pickOption(dateField(page, "Closing date").month, "");
    await expectDate(page, "Closing date", "");
    await expect(dropdown(page, "closesHour")).toBeDisabled();
    await page.getByRole("button", { name: "Save schedule" }).click();
    await continuePastOverlap(page, "Save anyway");
    await expect.poll(async () => (await findTermByLabel(term.label)).closesAt).toBeNull();
    await page.reload();
    await expectDate(page, "Closing date", "");
    await expectDate(page, "Opening date", "2028-12-15");
  });

  test("a date without a time fills in the start and the end of that day", async ({ page }) => {
    const course = await createTestCourse(tag);
    const term = await createTestTerm(testTermLabel(tag), [course.id]);
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);
    await expect(dropdown(page, "opensHour")).toBeDisabled();
    // Only a full date fills the time.
    await pickOption(dateField(page, "Opening date").day, "15");
    await pickOption(dateField(page, "Opening date").month, "12");
    await expect(dropdown(page, "opensHour")).toBeDisabled();
    await pickOption(dateField(page, "Opening date").year, "2028");
    await expectPicked(dropdown(page, "opensHour"), "12");
    await expectPicked(dropdown(page, "opensMinute"), "00");
    await expectPicked(dropdown(page, "opensPeriod"), "AM");
    await pickDate(page, "Closing date", "2028-12-31");
    await expectPicked(dropdown(page, "closesHour"), "11");
    await expectPicked(dropdown(page, "closesMinute"), "59");
    await expectPicked(dropdown(page, "closesPeriod"), "PM");
    await page.getByRole("button", { name: "Save schedule" }).click();
    await continuePastOverlap(page, "Save anyway");
    await expect(page.getByTestId("term-status")).toHaveText("Opens on 15 Dec 2028, 12:00 AM, closes 31 Dec 2028, 11:59 PM");
  });

  test("a term without courses can't be opened", async ({ page }) => {
    const term = await createTestTerm(testTermLabel(tag), []);
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);
    await expect(page.getByRole("button", { name: "Open now" })).toBeDisabled();
    await expect(page.getByText("Add at least one course to open this term.")).toBeVisible();
  });

  test("warns when another term is open, and opens anyway without closing the other", async ({ page }) => {
    const course = await createTestCourse(tag);
    const openLabel = testTermLabel(tag, "Fall", 1);
    const other = await createTestTerm(openLabel, [course.id], { opensAt: new Date(Date.now() - 60_000) });
    const term = await createTestTerm(testTermLabel(tag, "Fall", 2), [course.id]);
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);

    await page.getByRole("button", { name: "Open now" }).click();
    const warning = page.getByTestId("form-warning");
    await expect(warning).toContainText("Another term is open for registration at the same time");
    await expect(warning).toContainText(openLabel);
    await expect(page.getByTestId("term-status")).toHaveText("Closed");

    await warning.getByRole("button", { name: "Open anyway" }).click();
    await expect(page.getByTestId("term-status")).toHaveText("Open");
    expect(await findTermByLabel(other.label)).toMatchObject({ closesAt: null });
  });
});

test.describe("payment and contacts", () => {
  const bankRows = (page: Page) => page.getByTestId("bank-row").filter({ hasText: tag });

  async function addBank(page: Page, name: string) {
    await page.getByRole("button", { name: "Add bank account" }).click();
    const dialog = page.getByRole("dialog", { name: "Add bank account" });
    await dialog.getByLabel("Bank name").fill(name);
    await dialog.getByLabel("Account holder").fill("St. Philip College");
    await dialog.getByLabel("Account number").fill("1000 2345 6789");
    await dialog.getByRole("button", { name: "Add bank account" }).click();
    await expect(dialog).toBeHidden();
  }

  test("adds, edits, reorders and turns bank accounts off and on", async ({ page }) => {
    await signInAdmin(page, "/terms-courses/payment");
    await addBank(page, `Bank ${tag} A`);
    await addBank(page, `Bank ${tag} B`);
    await expect(bankRows(page)).toHaveText([new RegExp(`Bank ${tag} A`), new RegExp(`Bank ${tag} B`)]);

    await page.getByRole("button", { name: `Move Bank ${tag} B up` }).click();
    await expect(bankRows(page)).toHaveText([new RegExp(`Bank ${tag} B`), new RegExp(`Bank ${tag} A`)]);

    await page.getByRole("button", { name: `Edit Bank ${tag} A` }).click();
    const edit = page.getByRole("dialog", { name: `Edit Bank ${tag} A` });
    await edit.getByLabel("Account number").fill("1000 9999");
    await edit.getByRole("button", { name: "Save changes" }).click();
    await expect(edit).toBeHidden();
    const rowA = bankRows(page).filter({ hasText: `Bank ${tag} A` });
    await expect(rowA).toContainText("1000 9999");

    await page.getByRole("button", { name: `Turn off Bank ${tag} A` }).click();
    await expect(rowA).toContainText("Off");
    await page.getByRole("button", { name: `Turn on Bank ${tag} A` }).click();
    await expect(rowA).toContainText("On");
  });

  test("saves the why-we-charge note in Amharic and English", async ({ page }) => {
    await signInAdmin(page, "/terms-courses/payment");
    await page.getByLabel("Amharic").fill("ክፍያው የድረ ገጹን ወጪ ይሸፍናል።");
    await page.getByLabel("English").fill("The fee covers the cost of running the site.");
    await page.getByRole("button", { name: "Save note" }).click();
    await expect(page.getByText("Note saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Amharic")).toHaveValue("ክፍያው የድረ ገጹን ወጪ ይሸፍናል።");
    await expect(page.getByLabel("English")).toHaveValue("The fee covers the cost of running the site.");
  });

  test("saves contacts, keeps Telegram usernames without @, and refuses bad ones", async ({ page }) => {
    await signInAdmin(page, "/terms-courses/contacts");
    await page.getByLabel("Email").fill("help@stphilip.example");
    await page.getByLabel("Phone").fill("+251 911 234 567");
    await page.getByLabel("Telegram", { exact: true }).fill("@stphilip_help");
    await page.getByLabel("Telegram for late audio and video").fill("stphilip_late");
    await page.getByRole("button", { name: "Save contacts" }).click();
    await expect(page.getByText("Contacts saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Telegram", { exact: true })).toHaveValue("stphilip_help");
    await expect(page.getByLabel("Telegram for late audio and video")).toHaveValue("stphilip_late");
    await expect(page.getByLabel("Phone")).toHaveValue("+251 911 234 567");

    await page.getByLabel("Telegram", { exact: true }).fill("abc");
    await page.getByRole("button", { name: "Save contacts" }).click();
    await expect(page.getByTestId("form-error")).toContainText("5–32 letters, digits or underscores");
  });
});
