import { PrismaClient } from "@prisma/client";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  createTestCourses,
  createTestStaff,
  createTestTerm,
  dropdown,
  expectNoSidewaysScroll,
  expectPicked,
  pickOption,
  registerTestStudent,
  removeTestData,
  saveResults,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";

const db = new PrismaClient();
let tag: string;

test.beforeEach(() => {
  tag = testTag();
});
test.afterEach(async () => {
  await removeTestData(tag);
});

/** A student with two courses (the second added by staff, so it can be deleted), open as a Teacher. */
async function openStudent(page: Page) {
  const courses = await createTestCourses([
    { tag: `${tag}A`, nameEn: `Bible ${tag}` },
    // Long enough to wrap in its column at 1024px.
    { tag: `${tag}B`, nameEn: `Science, Religion and the Early Church Fathers ${tag}` },
  ]);
  const terms = [
    await createTestTerm(testTermLabel(tag), [courses[0].id]),
    await createTestTerm(testTermLabel(tag, "Spring", 1), [courses[1].id]),
  ];
  const first = await registerTestStudent(terms[0].id, courses[0].id);
  const termCourse = await db.termCourse.findFirstOrThrow({ where: { termId: terms[1].id } });
  await db.registration.create({
    data: {
      studentId: first.studentId,
      termId: terms[1].id,
      termCourseId: termCourse.id,
      choice: "STAFF_SELECTED",
      feeAmount: 1600,
      amountDue: 1600,
    },
  });
  await signInAndWait(page, await createTestStaff("TEACHER"));
  await page.goto(`/students/${first.studentId}`);
  const row = (course: { code: string }) => page.getByTestId("history-row").filter({ hasText: course.code });
  return { studentId: first.studentId, courses, terms, rowA: row(courses[0]), rowB: row(courses[1]) };
}

/** Where the text of an element's first line sits on the page. */
const textLine = (target: Locator) =>
  target.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const box = range.getClientRects()[0];
    return box.top + box.height / 2;
  });

test("one button counts the changes, marks the rows, lists them and saves them together", async ({ page }) => {
  const { studentId, courses, terms, rowA, rowB } = await openStudent(page);
  const form = page.getByTestId("save-results-form");
  const button = form.getByRole("button");
  const changed = page.getByTestId("result-changed");

  await expect(page.getByTestId("history-row").getByRole("button", { name: /save/i })).toHaveCount(0);
  await expect(button).toHaveText("Save results");
  await expect(button).toBeDisabled();
  await expect(changed).toHaveCount(0);

  await pickOption(dropdown(rowA, "result"), "PASSED");
  await expect(button).toHaveText("Save 1 result");
  await expect(button).toBeEnabled();
  await expect(rowA.getByTestId("result-changed")).toHaveText("Changed from Not set");
  await pickOption(dropdown(rowB, "result"), "FAILED");
  await expect(button).toHaveText("Save 2 results");
  await expect(changed).toHaveCount(2);

  // Back to the saved value: not a change any more.
  await pickOption(dropdown(rowB, "result"), "UNSET");
  await expect(rowB.getByTestId("result-changed")).toHaveCount(0);
  await expect(button).toHaveText("Save 1 result");
  await pickOption(dropdown(rowB, "result"), "FAILED");

  await button.click();
  const popup = page.getByRole("dialog", { name: "Save 2 results?" });
  const items = popup.getByRole("listitem");
  await expect(items).toHaveCount(2);
  for (const [index, change] of [
    [0, "Not set → Passed"],
    [1, "Not set → Failed"],
  ] as const) {
    const item = items.filter({ hasText: courses[index].nameEn });
    await expect(item).toContainText(terms[index].label);
    await expect(item).toContainText(change);
  }
  await expectNoSidewaysScroll(page);
  await popup.getByRole("button", { name: "Cancel" }).click();
  await expect(changed).toHaveCount(2);

  await saveResults(page, 2);
  await expect(form.getByTestId("form-success")).toHaveText("2 results saved.");
  await expect(button).toHaveText("Save results");
  await expect(button).toBeDisabled();
  await expect(changed).toHaveCount(0);
  await expectPicked(dropdown(rowA, "result"), "PASSED");
  await expectPicked(dropdown(rowB, "result"), "FAILED");
  const saved = await db.registration.findMany({ where: { studentId }, select: { result: true } });
  expect(saved.map((row) => row.result).sort()).toEqual(["FAILED", "PASSED"]);
});

test("a refusal keeps the changes and shows beside the button; nothing is saved", async ({ page }) => {
  const { studentId, rowA, rowB } = await openStudent(page);
  await pickOption(dropdown(rowA, "result"), "PASSED");
  await pickOption(dropdown(rowB, "result"), "FAILED");
  // Someone else deletes one of the rows meanwhile.
  await db.registration.deleteMany({ where: { studentId, choice: "STAFF_SELECTED" } });
  await saveResults(page, 2);
  await expect(page.getByTestId("save-results-form").getByTestId("form-error")).toContainText("Nothing was saved");
  await expect(page.getByTestId("result-changed")).toHaveCount(2);
  expect((await db.registration.findFirstOrThrow({ where: { studentId } })).result).toBe("UNSET");
});

test("the button is at the top right and the rows line up", async ({ page, isMobile }) => {
  test.skip(isMobile, "Checks every width itself.");
  const { rowA, rowB, courses } = await openStudent(page);
  await pickOption(dropdown(rowA, "result"), "PASSED");
  await pickOption(dropdown(rowB, "result"), "FAILED");
  const button = page.getByTestId("save-results-form").getByRole("button");
  const table = page.getByTestId("course-history");

  for (const width of [360, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoSidewaysScroll(page);
    const [b, t] = [(await button.boundingBox())!, (await table.boundingBox())!];
    expect(b.y + b.height, `button above the table at ${width}`).toBeLessThanOrEqual(t.y);
    expect(Math.abs(b.x + b.width - (t.x + t.width)), `button on the right at ${width}`).toBeLessThanOrEqual(1);
    if (width < 1024) continue;

    for (const [row, course] of [
      [rowA, courses[0]],
      [rowB, courses[1]],
    ] as const) {
      const first = [
        await textLine(row.getByText(course.nameEn, { exact: true })),
        await textLine(dropdown(row, "result").locator("span").first()),
        await textLine(row.getByTestId("history-choice")),
      ];
      const second = [
        await textLine(row.getByText(course.code, { exact: true })),
        await textLine(row.getByTestId("result-changed")),
      ];
      const remove = row.getByRole("button", { name: "Delete row" });
      if (await remove.count()) second.push(await textLine(remove));
      for (const line of [first, second]) {
        expect(Math.max(...line) - Math.min(...line), `${course.nameEn} at ${width}: ${line}`).toBeLessThanOrEqual(2);
      }
    }
  }
});

test("Save status is greyed out until the status changes", async ({ page }) => {
  await openStudent(page);
  const form = page.getByTestId("status-form");
  const box = dropdown(form, "status");
  const save = form.getByRole("button", { name: "Save status" });
  const before = (await box.getAttribute("data-value"))!;
  await expect(save).toBeDisabled();
  await pickOption(box, "GRADUATED");
  await expect(save).toBeEnabled();
  await pickOption(box, before);
  await expect(save).toBeDisabled();
  await pickOption(box, "GRADUATED");
  await save.click();
  await page.getByRole("dialog", { name: "Change status?" }).getByRole("button", { name: "Save status" }).click();
  await expect(form.getByTestId("form-success")).toHaveText("Status updated.");
  await expect(save).toBeDisabled();
});
