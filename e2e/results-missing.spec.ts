import { expect, test } from "@playwright/test";
import {
  CHECK_WIDTHS,
  chooseFilter,
  createTestStaff,
  createTestTerm,
  dropdown,
  dropdownChoices,
  expectBeside,
  expectBoxesFit,
  expectNoSidewaysScroll,
  expectNothingCut,
  expectPicked,
  openDropdown,
  openFilters,
  pickOption,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";
import { createRegistration, createTermAndCourse, paymentDb as db, removePaymentData, type TestTerm } from "./payment-helpers";

/** Dashboard ticket 02: "Not set (took the course)" in the student directory. How Home counts them: home*.spec.ts. */

const RESULTS = ["Not set", "Passed", "Failed"];
const MISSING = "Not set (took the course)";

let tag: string;
let place: TestTerm;

test.beforeEach(async () => {
  tag = testTag();
  place = await createTermAndCourse(tag);
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

/** Four who took the course and have no result, and three who don't belong to them. */
async function everyKind() {
  await createRegistration(tag, place, { name: "Paid", paymentStatus: "APPROVED" });
  await createRegistration(tag, place, { name: "Covered", paymentStatus: "COVERED_BY_SCHOLARSHIP" });
  const ticked = await createRegistration(tag, place, { name: "Ticked", paymentStatus: "DECLINED" });
  await db.registration.update({ where: { id: ticked.registration.id }, data: { enrolledOnHsuAt: new Date() } });
  await createRegistration(tag, place, { name: "Added", choice: "STAFF_SELECTED", paymentStatus: "NOT_SUBMITTED" });
  await createRegistration(tag, place, { name: "Waiting", paymentStatus: "PENDING_REVIEW" });
  await createRegistration(tag, place, { name: "Declined", paymentStatus: "DECLINED" });
  await createRegistration(tag, place, { name: "Passed", paymentStatus: "APPROVED", result: "PASSED" });
  await db.student.updateMany({ where: { firstName: "Ticked", lastName: tag }, data: { status: "WITHDRAWAL_SUBMITTED" } });
}

test("the filter finds who took the course, together with the other filters, Back, a reload and Clear", async ({ page, isMobile }) => {
  await everyKind();
  await signInAndWait(page, await createTestStaff("TEACHER"));
  await page.goto(`/students?termId=${place.term.id}`);
  const rows = page.getByTestId("student-row");
  const result = dropdown(page, "result");
  const shows = async (names: string[], filters: number) => {
    await expect(rows).toHaveCount(names.length);
    for (const name of names) await expect(rows.filter({ hasText: `${name} ${tag}` })).toHaveCount(1);
    if (isMobile) await expect(page.getByRole("button", { name: `Filters (${filters})`, exact: true })).toBeVisible();
  };
  await shows(["Paid", "Covered", "Ticked", "Added", "Waiting", "Declined", "Passed"], 1);
  await openFilters(page);
  expect(await dropdownChoices(result)).toEqual(["Any result", "Not set", MISSING, "Passed", "Failed"]);

  await chooseFilter(page, "result", "UNSET");
  await shows(["Paid", "Covered", "Ticked", "Added", "Waiting", "Declined"], 2);
  await chooseFilter(page, "result", "MISSING");
  await expect(page).toHaveURL(`/students?termId=${place.term.id}&result=MISSING`);
  const four = ["Paid", "Covered", "Ticked", "Added"];
  await shows(four, 2);
  await expect(result).toContainText(MISSING);

  await chooseFilter(page, "status", "WITHDRAWAL_SUBMITTED");
  await shows(["Ticked"], 3);
  await page.goBack();
  await shows(four, 2);
  await expectPicked(result, "MISSING");
  await page.reload();
  await shows(four, 2);
  await expectPicked(result, "MISSING");

  // Another term: about the same registration.
  const other = await createTermAndCourse(`${tag}B`);
  await page.goto(`/students?termId=${other.term.id}&result=MISSING`);
  await expect(rows).toHaveCount(0);

  await page.goto(`/students?termId=${place.term.id}&result=MISSING`);
  await page.getByLabel("Search").fill(`Covered`);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(`/students?q=Covered&termId=${place.term.id}&result=MISSING`);
  await shows(["Covered"], 2);
  await page.getByRole("link", { name: "Clear" }).click();
  await expect(page).toHaveURL("/students");
  await expectPicked(result, "");

  // What isn't a choice is ignored.
  await page.goto(`/students?termId=${place.term.id}&result=missing`);
  await expect(rows).toHaveCount(7);
  await expectPicked(result, "");
});

test("Previous and Next keep it", async ({ page }) => {
  const people = Array.from({ length: 51 }, (_, i) => ({ id: `${tag}-${i}`.toLowerCase(), firstName: `Many${i}`, lastName: tag, source: "NEW_FORM" as const }));
  await db.student.createMany({ data: people });
  await db.registration.createMany({
    data: people.map(({ id }) => ({
      studentId: id,
      termId: place.term.id,
      termCourseId: place.termCourse.id,
      choice: "NEXT_COURSE" as const,
      feeAmount: 1600,
      amountDue: 1600,
      paymentStatus: "APPROVED" as const,
    })),
  });
  await createRegistration(tag, place, { name: "Waiting", paymentStatus: "PENDING_REVIEW" });
  await signInAndWait(page, await createTestStaff("ADMIN"));
  await page.goto(`/students?courseId=${place.course.id}&termId=${place.term.id}&result=MISSING`);
  await expect(page.getByTestId("directory-page-info")).toContainText("Showing 1–50 of 51");
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL(`/students?courseId=${place.course.id}&termId=${place.term.id}&result=MISSING&page=2`);
  await expect(page.getByTestId("student-row")).toHaveCount(1);
  await page.getByRole("link", { name: "Previous" }).click();
  await expect(page.getByTestId("student-row")).toHaveCount(50);
});

/** As the filter "Not set" always did: who has a result leaves the list, and the message stays. */
for (const [filter, label] of [["UNSET", "Not set"], ["MISSING", MISSING]] as const) {
  test(`batch list with “${label}”: who gets a result leaves it, and the message stays`, async ({ page }) => {
    for (const name of ["Ann", "Ben", "Cal"]) await createRegistration(tag, place, { name, paymentStatus: "APPROVED" });
    await signInAndWait(page, await createTestStaff("TEACHER"));
    // From Home: the term and the filter are there, and staff pick the course.
    await page.goto(`/students?termId=${place.term.id}&result=${filter}`);
    await expect(page.getByTestId("batch-results")).toHaveCount(0);
    await chooseFilter(page, "courseId", place.course.id);
    const batch = page.getByTestId("batch-results");
    const rows = page.getByTestId("student-row");
    await expect(rows).toHaveCount(3);
    await expect(page.getByTestId("row-result")).toHaveText([/Not set$/, /Not set$/, /Not set$/]);
    expect(await dropdownChoices(page.getByTestId("batch-result"))).toEqual(RESULTS);

    const save = async (button: string) => {
      await batch.getByRole("button", { name: button }).click();
      await page.getByRole("dialog", { name: "Batch set results?" }).getByRole("button", { name: "Save results" }).click();
    };
    await rows.filter({ hasText: `Ben ${tag}` }).getByTestId("batch-student-checkbox").check();
    await pickOption(page.getByTestId("batch-result"), "FAILED");
    await save("Set result for 1 selected");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: `Ben ${tag}` })).toHaveCount(0);
    await expect(batch.getByTestId("form-success")).toHaveText("Updated 1 student.");
    // On a phone "Only this page · …" stands between them, on two lines.
    await expectBeside(batch.getByTestId("form-success"), batch.getByRole("button", { name: "Select students first" }), 64);
    await expect(page).toHaveURL(`/students?courseId=${place.course.id}&termId=${place.term.id}&result=${filter}`);

    await page.getByTestId("batch-select-all").check();
    await pickOption(page.getByTestId("batch-result"), "PASSED");
    await save("Set result for 2 selected");
    await expect(batch.getByTestId("form-success")).toHaveText("Updated 2 students.");
    await expect(rows).toHaveCount(0);
    await expect(batch).toContainText("No students match these filters.");
    await expectNoSidewaysScroll(page);
    const saved = await db.registration.findMany({ where: { termId: place.term.id }, select: { result: true, student: { select: { firstName: true } } } });
    expect(Object.fromEntries(saved.map(({ result, student }) => [student.firstName, result]))).toEqual({ Ann: "PASSED", Ben: "FAILED", Cal: "PASSED" });
  });
}

test("where a result is set, the choices stay the three", async ({ page }) => {
  const { student } = await createRegistration(tag, place, { name: "Paid", paymentStatus: "APPROVED" });
  await signInAndWait(page, await createTestStaff("TEACHER"));
  await page.goto(`/students/${student.id}`);
  const boxes = dropdown(page, "result");
  await expect(boxes).toHaveCount(2); // in the history, and in "Add past course history"
  for (const box of await boxes.all()) expect((await dropdownChoices(box)).filter((choice) => !/^Choose/.test(choice))).toEqual(RESULTS);
});

test("its label can be read at every width, in the list and in the box, and so can the longest status and the search", async ({ page, isMobile }) => {
  test.skip(isMobile, "sets the widths itself");
  await createRegistration(tag, place, { name: "Paid", paymentStatus: "APPROVED" });
  await signInAndWait(page, await createTestStaff("TEACHER"));
  for (const width of CHECK_WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/students?result=MISSING&status=WITHDRAWAL_SUBMITTED`);
    await openFilters(page);
    const box = dropdown(page, "result");
    await expect(box).toContainText(MISSING);
    await expectBoxesFit(page.locator('form[method="get"]'));
    // What the search is for, whole: an input cuts its placeholder without a sign.
    const search = page.getByRole("textbox", { name: "Search" }).or(page.getByRole("searchbox", { name: "Search" }));
    const room = await search.evaluate((input: HTMLInputElement) => {
      const style = getComputedStyle(input);
      const pen = document.createElement("canvas").getContext("2d")!;
      pen.font = style.font;
      return input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - pen.measureText(input.placeholder).width;
    });
    expect(room, `search at ${width}px`).toBeGreaterThan(8);
    const list = await openDropdown(box);
    await expectNothingCut(list);
    await expect(list.getByRole("option", { name: MISSING })).toBeInViewport({ ratio: 1 });
    await expectNoSidewaysScroll(page);
    await page.keyboard.press("Escape");
  }
});

test("the picked term can be read up to its number at every width: “Fall 3”, not “Fall …”", async ({ page, isMobile }) => {
  test.skip(isMobile, "sets the widths itself");
  const label = testTermLabel(tag, "Summer", 3); // the longest name a term has
  const term = await createTestTerm(label, [place.course.id]);
  await signInAndWait(page, await createTestStaff("TEACHER"));
  for (const width of CHECK_WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/students?termId=${term.id}&result=MISSING`);
    await openFilters(page);
    const box = dropdown(page, "termId");
    await expect(box).toContainText(label);
    const room = await box.evaluate((button, name) => {
      const texts = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      let text = texts.nextNode();
      while (text && !text.textContent!.includes(name)) text = texts.nextNode();
      const range = document.createRange();
      range.setStart(text!, 0);
      range.setEnd(text!, text!.textContent!.indexOf(name) + name.length);
      const dots = 14; // what "…" takes at the end
      return text!.parentElement!.getBoundingClientRect().right - dots - range.getBoundingClientRect().right;
    }, label.split(" (")[0]);
    expect(room, `${width}px`).toBeGreaterThanOrEqual(0);
  }
});
