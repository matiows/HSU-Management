import { expect, test, type Page } from "@playwright/test";
import { addisInputs, dayInput, formatAddis, formatDay, halfwayClosing, type TermDates } from "../src/lib/catalog-rules";
import { addisToday, addisYear } from "../src/lib/date-rules";
import {
  createTestCourse,
  createTestCourses,
  createTestStaff,
  createTestTerm,
  currentDates,
  CHECK_WIDTHS,
  dateField,
  datesIn,
  dropdown,
  dropdownChoices,
  expectBeside,
  expectBoxesFit,
  expectDate,
  expectNoSidewaysScroll,
  expectPageBehindLocked,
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

/** The status of an open term without a closing time. */
const openUntilHalfway = (term: TermDates) => `Open until ${formatAddis(halfwayClosing(term))}`;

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
  test("after a registration, year, term and delete are locked; fee and dates still change", async ({ page }) => {
    const course = await createTestCourse(tag, `Registered ${tag}`);
    const label = testTermLabel(tag);
    const year = label.slice(0, 4);
    const term = await createTestTerm(label, [course.id]);
    await registerTestStudent(term.id, course.id);
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);

    for (const name of ["Academic year", "Term"]) {
      await expect(page.getByRole("combobox", { name, exact: true })).toBeDisabled();
    }
    await expect(page.getByText("Locked: students have registered in this term.")).toBeVisible();
    await expect(page.getByText("This term can't be deleted: students have registered in it.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete term" })).toHaveCount(0);
    const registeredBox = page.getByRole("checkbox", { name: new RegExp(`Registered ${tag}`) });
    await expect(registeredBox).toBeDisabled();
    await expect(registeredBox).toBeChecked();

    await page.getByLabel("Fee (birr)").fill("1750");
    await pickDate(page, "End date", `${year}-12-27`);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Changes saved.")).toBeVisible();
    await expectDate(page, "End date", `${year}-12-27`);
    expect(await findTermByLabel(label)).toMatchObject({ fee: 1750, endsOn: new Date(`${year}-12-27T00:00:00Z`) });
    await page.reload();
    await expectDate(page, "End date", `${year}-12-27`);
  });
});

test.describe("term date dropdowns", () => {
  test("day, month by name and year, all required; years 2024 to this year + 2", async ({ page }) => {
    await signInAdmin(page, "/terms-courses/terms/new");
    await expect(page.locator('input[type="date"]')).toHaveCount(0);
    await expect(page.locator("select")).toHaveCount(0);
    const start = dateField(page, "Start date");
    expect(await dropdownChoices(start.day)).toEqual(Array.from({ length: 31 }, (_, i) => String(i + 1)));
    expect(await dropdownChoices(start.month)).toEqual([
      "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ]);
    const thisYear = addisYear(new Date());
    const years = Array.from({ length: thisYear + 3 - 2024 }, (_, i) => String(2024 + i));
    expect(await dropdownChoices(start.year)).toEqual(years);
    await expectNoSidewaysScroll(page);
  });

  // Never saves: the browser itself refuses, so this can run beside other tests.
  test("no date, a half-picked date or a day the month doesn't have is refused under the date", async ({ page }) => {
    await signInAdmin(page, "/terms-courses/terms/new");
    const start = dateField(page, "Start date");
    const end = dateField(page, "End date");
    const create = page.getByRole("button", { name: "Create term" });
    await create.click();
    await expect(start.group.getByTestId("date-problem")).toHaveText("Pick the day, month and year.");
    await expect(end.group.getByTestId("date-problem")).toHaveText("Pick the day, month and year.");

    await pickDate(page, "Start date", "2027-02-31");
    await expect(start.group.getByTestId("date-problem")).toHaveText("31 Feb 2027 isn't a real date.");
    await pickOption(start.day, "28");
    await expect(start.group.getByTestId("date-problem")).toHaveCount(0);
    await pickOption(end.day, "30");
    await create.click();
    await expect(end.group.getByTestId("date-problem")).toHaveText("Pick the day, month and year.");
    await expect(page).toHaveURL("/terms-courses/terms/new");
  });

  test("a saved year outside the range is kept", async ({ page }) => {
    const term = await createTestTerm(testTermLabel(tag), [], {
      startsOn: new Date("2102-11-01T00:00:00Z"),
      endsOn: new Date("2102-12-20T00:00:00Z"),
    });
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);
    await expectDate(page, "Start date", "2102-11-01");
    await expectDate(page, "End date", "2102-12-20");
    await expect(dateField(page, "End date").month).toHaveText("Dec");
    await expectNoSidewaysScroll(page);
  });
});

test.describe("terms list", () => {
  test("shows open, current, upcoming (soonest first), then past terms (newest first), each with its dates", async ({ page }) => {
    const course = await createTestCourse(tag);
    const term = (year: number, options = {}) =>
      createTestTerm(`${year}-${year + 1}: Fall 3 (e2e-${tag})`, [course.id], options);
    const pastOlder = await term(2001, datesIn(2001));
    const upcomingLater = await term(2102, { startsOn: new Date("2102-11-03T00:00:00Z") });
    const upcomingSooner = await term(2100, { opensAt: new Date("2099-12-01T00:00:00Z") });
    const pastNewer = await term(2002, datesIn(2002));
    const current = await term(2098, currentDates());
    const open = await term(2101, { opensAt: new Date(Date.now() - 60_000) });

    await signInAdmin(page, "/terms-courses");
    const rows = page.getByTestId("term-row").filter({ hasText: tag });
    await expect(rows).toHaveText(
      [open, current, upcomingSooner, upcomingLater, pastNewer, pastOlder].map((t) => new RegExp(`^${t.label.slice(0, 9)}`)),
    );
    await expect(rows.getByTestId("term-dates")).toHaveText([
      "1 Nov 2101 – 31 Dec 2101",
      `${formatDay(current.startsOn)} – ${formatDay(current.endsOn)}`,
      "1 Nov 2100 – 31 Dec 2100",
      "3 Nov 2102 – 31 Dec 2102",
      "1 Nov 2002 – 20 Dec 2002",
      "1 Nov 2001 – 20 Dec 2001",
    ]);
    // Always the real closing date: the halfway day when no closing time is set.
    const status = (t: { label: string }) => rows.filter({ hasText: t.label }).getByTestId("term-status");
    await expect(status(open)).toHaveText("Open until 1 Dec 2101, 11:59 PM");
    await expect(status(upcomingSooner)).toHaveText("Opens on 1 Dec 2099, 3:00 AM, closes 1 Dec 2100, 11:59 PM");
    await expect(status(current)).toHaveText("Closed");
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

  test("new term: year, term and both dates are fully readable at every width", async ({ page }) => {
    await signInAdmin(page, "/terms-courses/terms/new");
    const dates = page.locator("main");
    await pickDate(page, "End date", "2026-05-31");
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
    await expect(page.getByTestId("term-status")).toHaveText(openUntilHalfway(term));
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

    // The blank choice clears the closing date: registration then stays open until the halfway day.
    await pickOption(dateField(page, "Closing date").month, "");
    await expectDate(page, "Closing date", "");
    await expect(dropdown(page, "closesHour")).toBeDisabled();
    await page.getByRole("button", { name: "Save schedule" }).click();
    await continuePastOverlap(page, "Save anyway");
    await expect.poll(async () => (await findTermByLabel(term.label)).closesAt).toBeNull();
    await page.reload();
    await expectDate(page, "Closing date", "");
    await expectDate(page, "Opening date", "2028-12-15");
    await expect(page.getByTestId("term-status")).toHaveText(
      openUntilHalfway(term).replace("Open until", "Opens on 15 Dec 2028, 9:15 AM, closes"),
    );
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

    await expect(warning).toContainText(`${openLabel}: ${openUntilHalfway(other)}`);
    await warning.getByRole("button", { name: "Open anyway" }).click();
    await expect(page.getByTestId("term-status")).toHaveText(openUntilHalfway(term));
    expect(await findTermByLabel(other.label)).toMatchObject({ closesAt: null });
  });
});

test.describe("registration closes by halfway", () => {
  const DAY_MS = 86_400_000;
  const fromToday = (days: number) => new Date(addisToday(new Date()).getTime() + days * DAY_MS);

  test("Open now after the halfway day is refused, naming that day", async ({ page }) => {
    const course = await createTestCourse(tag);
    const term = await createTestTerm(testTermLabel(tag), [course.id], datesIn(2020));
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);
    const open = page.getByRole("button", { name: "Open now" });
    await open.click();
    const error = page.getByTestId("form-error");
    await expect(error).toHaveText(
      "This term can't open any more: the last day to register was 26 Nov 2020, halfway through the term.",
    );
    await expectBeside(error, open);
    await expect(page.getByTestId("term-status")).toHaveText("Closed");
    await expectNoSidewaysScroll(page);
    expect((await findTermByLabel(term.label)).opensAt).toBeNull();
  });

  test("an opening or closing time after the halfway day is refused; the page says when that is", async ({ page }) => {
    const course = await createTestCourse(tag);
    // 60 days, so the halfway day is 40 days from now.
    const term = await createTestTerm(testTermLabel(tag), [course.id], { startsOn: fromToday(10), endsOn: fromToday(69) });
    const lastDay = formatDay(fromToday(40));
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);
    await expect(page.getByText(`Registration closes on ${lastDay}, 11:59 PM at the latest, halfway through the term.`)).toBeVisible();

    const save = page.getByRole("button", { name: "Save schedule" });
    const error = page.getByTestId("form-error");
    await pickDate(page, "Opening date", dayInput(fromToday(41)));
    await save.click();
    await expect(error).toHaveText(`The opening time is too late: the last day to register is ${lastDay}, halfway through the term.`);
    await pickDate(page, "Opening date", dayInput(fromToday(20)));
    await pickDate(page, "Closing date", dayInput(fromToday(41)));
    await save.click();
    await expect(error).toHaveText(`The closing time is too late: the last day to register is ${lastDay}, halfway through the term.`);
    await expectBeside(error, save);
    expect(await findTermByLabel(term.label)).toMatchObject({ opensAt: null, closesAt: null });

    await pickDate(page, "Closing date", dayInput(fromToday(40)));
    await save.click();
    await continuePastOverlap(page, "Save anyway");
    await expect(page.getByTestId("term-status")).toHaveText(`Opens on ${formatDay(fromToday(20))}, 12:00 AM, closes ${lastDay}, 11:59 PM`);
  });

  test("dates that move the closing date ask first; Cancel saves nothing", async ({ page }) => {
    const course = await createTestCourse(tag);
    const term = await createTestTerm(testTermLabel(tag), [course.id], { opensAt: new Date(Date.now() - 60_000) });
    const year = term.label.slice(0, 4);
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);
    const status = page.getByTestId("term-status");
    const save = page.getByRole("button", { name: "Save changes" });
    const success = page.getByTestId("form-success").filter({ hasText: "Changes saved." });

    // Half of 60 days is half of 61, rounded down: the closing date stays, so there is no question.
    await pickOption(dateField(page, "End date").day, "30");
    await save.click();
    await expect(success).toBeVisible();

    await pickOption(dateField(page, "End date").day, "20");
    await save.click();
    const question = page.getByRole("dialog", { name: "Change the closing date?" });
    await expect(question).toContainText(
      `With these dates, registration closes on 26 Nov ${year}, 11:59 PM instead of 1 Dec ${year}, 11:59 PM.`,
    );
    await expectPageBehindLocked(page);
    await expectNoSidewaysScroll(page);
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(question).toBeHidden();
    await expect(status).toHaveText(`Open until 1 Dec ${year}, 11:59 PM`);
    expect(dayInput((await findTermByLabel(term.label)).endsOn)).toBe(`${year}-12-30`);
    // What was picked stays, so it can be saved after all.
    await expectDate(page, "End date", `${year}-12-20`);

    await save.click();
    await question.getByRole("button", { name: "Save changes" }).click();
    await expect(success).toBeVisible();
    await expect(question).toBeHidden();
    await expect(status).toHaveText(`Open until 26 Nov ${year}, 11:59 PM`);
    expect(dayInput((await findTermByLabel(term.label)).endsOn)).toBe(`${year}-12-20`);
  });

  test("dates that would end registration before a scheduled opening are refused", async ({ page }) => {
    const course = await createTestCourse(tag);
    const label = testTermLabel(tag);
    const year = label.slice(0, 4);
    const term = await createTestTerm(label, [course.id], { opensAt: new Date(`${year}-11-28T06:00:00Z`) });
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);
    await pickOption(dateField(page, "End date").day, "20");
    const save = page.getByRole("button", { name: "Save changes" });
    await save.click();
    const error = page.getByTestId("form-error");
    await expect(error).toHaveText(
      `With these dates, registration closes on 26 Nov ${year}, 11:59 PM, before its scheduled opening on 28 Nov ${year}, 9:00 AM. Move the opening time first, then change the dates.`,
    );
    await expectBeside(error, save);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(dayInput((await findTermByLabel(label)).endsOn)).toBe(`${year}-12-31`);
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
