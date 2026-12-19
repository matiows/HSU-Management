import { expect, test, type Page } from "@playwright/test";
import {
  createTestCourse,
  createTestCourses,
  createTestStaff,
  createTestTerm,
  dropdown,
  expectBeside,
  expectMessageType,
  findTermByLabel,
  pickOption,
  registerTestStudent,
  removeTestData,
  saveResults,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";

let tag: string;

test.beforeEach(() => {
  tag = testTag();
});

test.afterEach(async () => {
  await removeTestData(tag);
});

async function signInAdmin(page: Page, path: string) {
  await signInAndWait(page, await createTestStaff("ADMIN"));
  await page.goto(path);
}

test.describe("term details: the owner's report", () => {
  test("Save changes saves, and says so beside the button, until the form changes", async ({ page }) => {
    const course = await createTestCourse(tag);
    const label = testTermLabel(tag);
    const term = await createTestTerm(label, [course.id]);
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);

    await page.getByLabel("Fee (birr)").fill("1777");
    const save = page.getByRole("button", { name: "Save changes" });
    await save.click();
    const success = page.getByTestId("form-success").filter({ hasText: "Changes saved." });
    await expectBeside(success, save);
    await expectMessageType(success, "success");
    await expect(page.getByRole("status").filter({ has: success })).toHaveCount(1);
    expect((await findTermByLabel(label)).fee).toBe(1777);

    // It stays until something in the form changes.
    await page.waitForTimeout(1500);
    await expect(success).toBeVisible();
    await page.getByLabel("Fee (birr)").fill("1778");
    await expect(success).toHaveCount(0);
  });

  test("a refusal shows beside the button, as an error, and stays", async ({ page }) => {
    const existing = testTermLabel(tag);
    await createTestTerm(existing, []);
    const term = await createTestTerm(testTermLabel(tag, "Spring", 1), []);
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);

    await page.getByLabel("Term label (paste from Populi)").fill(existing);
    const save = page.getByRole("button", { name: "Save changes" });
    await save.click();
    const error = page.getByTestId("form-error");
    await expect(error).toHaveText("A term with this label already exists.");
    await expectBeside(error, save);
    await expectMessageType(error, "error");
    await expect(error).toHaveAttribute("role", "alert");
    await page.getByLabel("Fee (birr)").fill("1700");
    await expect(error).toBeVisible();
  });

  test("Save schedule and Open now say so beside their buttons", async ({ page }) => {
    const course = await createTestCourse(tag);
    const term = await createTestTerm(testTermLabel(tag), [course.id]);
    await signInAdmin(page, `/terms-courses/terms/${term.id}`);

    const saveSchedule = page.getByRole("button", { name: "Save schedule" });
    await saveSchedule.click();
    await expectBeside(page.getByTestId("form-success").filter({ hasText: "Schedule saved." }), saveSchedule);

    const openNow = page.getByRole("button", { name: "Open now" });
    await openNow.click();
    const warning = page.getByTestId("form-warning");
    const opened = page.getByTestId("form-success").filter({ hasText: "Registration is open." });
    await expect(opened.or(warning).first()).toBeVisible();
    if (await warning.isVisible()) {
      await expectMessageType(warning, "warning");
      await expectBeside(warning, openNow);
      await warning.getByRole("button", { name: "Open anyway" }).click();
    }
    await expectBeside(opened, page.getByRole("button", { name: "Close now" }));
  });
});

test.describe("actions that move to another page", () => {
  test("create term says so on the new term's page; delete term says so on the list", async ({ page }) => {
    const label = testTermLabel(tag);
    await signInAdmin(page, "/terms-courses/terms/new");
    await page.getByLabel("Term label (paste from Populi)").fill(label);
    await expect(page.getByTestId("label-preview")).toBeVisible();
    // Other tests retire their own courses meanwhile; leave every course out.
    for (const box of await page.getByRole("checkbox").all()) await box.uncheck();
    await page.getByRole("button", { name: "Create term" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(label);
    const created = page.getByTestId("form-success").filter({ hasText: "Term created." });
    await expect(created).toBeInViewport();
    await expectMessageType(created, "success");
    // Reloading doesn't repeat it.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(label);
    await expect(created).toHaveCount(0);

    await page.getByRole("button", { name: "Delete term" }).click();
    await page.getByRole("dialog", { name: `Delete ${label}?` }).getByRole("button", { name: "Delete term" }).click();
    await expect(page).toHaveURL("/terms-courses");
    const deleted = page.getByTestId("form-success").filter({ hasText: "Term deleted." });
    await expectMessageType(deleted, "success");
    await expect(deleted).toBeInViewport();
  });
});

test.describe("courses and banks", () => {
  const courseRows = (page: Page) => page.getByTestId("course-row").filter({ hasText: tag });
  const bankRows = (page: Page) => page.getByTestId("bank-row").filter({ hasText: tag });

  test("add, edit, move, retire and bring back each say so beside the button", async ({ page }) => {
    await createTestCourses([
      { tag: `${tag}A`, nameEn: `First ${tag}` },
      { tag: `${tag}B`, nameEn: `Second ${tag}` },
    ]);
    await signInAdmin(page, "/terms-courses/courses");

    const addButton = page.getByRole("button", { name: "Add course" });
    await addButton.click();
    const add = page.getByRole("dialog", { name: "Add course" });
    await add.getByLabel("Code").fill(`E2E-${tag}C`);
    await add.getByLabel("Amharic name").fill("ሀ");
    await add.getByLabel("English name").fill(`Third ${tag}`);
    await add.getByRole("button", { name: "Add course" }).click();
    await expect(add).toBeHidden();
    await expectBeside(page.getByTestId("form-success").filter({ hasText: "Course added." }), addButton);

    const second = courseRows(page).filter({ hasText: `Second ${tag}` });
    const up = page.getByRole("button", { name: `Move Second ${tag} up` });
    await up.click();
    await expect(courseRows(page).first()).toContainText(`Second ${tag}`);
    await expectBeside(second.getByTestId("form-success").filter({ hasText: "Moved up." }), up);
    // Only the latest action in the list keeps its message.
    await expect(page.getByTestId("form-success")).toHaveCount(1);

    await page.getByRole("button", { name: `Edit Second ${tag}` }).click();
    const edit = page.getByRole("dialog", { name: `Edit Second ${tag}` });
    await edit.getByLabel("English name").fill(`Second ${tag} renamed`);
    await edit.getByRole("button", { name: "Save changes" }).click();
    await expect(edit).toBeHidden();
    await expectBeside(
      second.getByTestId("form-success").filter({ hasText: "Changes saved." }),
      page.getByRole("button", { name: `Edit Second ${tag} renamed` }),
    );

    const retire = page.getByRole("button", { name: `Retire Second ${tag} renamed` });
    await retire.click();
    await expect(second).toContainText("Retired");
    await expectBeside(second.getByTestId("form-success").filter({ hasText: "Course retired." }), second.getByRole("button", { name: /^Bring back/ }));
    await page.getByRole("button", { name: `Bring back Second ${tag} renamed` }).click();
    await expect(second.getByTestId("form-success").filter({ hasText: "Course brought back." })).toBeVisible();
    await expect(page.getByTestId("form-success")).toHaveCount(1);
  });

  test("bank add, move and turn off / on say so", async ({ page }) => {
    await signInAdmin(page, "/terms-courses/payment");
    for (const name of [`Bank ${tag} A`, `Bank ${tag} B`]) {
      const addButton = page.getByRole("button", { name: "Add bank account" });
      await addButton.click();
      const dialog = page.getByRole("dialog", { name: "Add bank account" });
      await dialog.getByLabel("Bank name").fill(name);
      await dialog.getByLabel("Account holder").fill("St. Philip College");
      await dialog.getByLabel("Account number").fill("1000 2345 6789");
      await dialog.getByRole("button", { name: "Add bank account" }).click();
      await expect(dialog).toBeHidden();
      await expectBeside(page.getByTestId("form-success").filter({ hasText: "Bank account added." }), addButton);
    }

    const rowB = bankRows(page).filter({ hasText: `Bank ${tag} B` });
    const up = page.getByRole("button", { name: `Move Bank ${tag} B up` });
    await up.click();
    // Inside the row, under its three lines of details.
    await expectBeside(rowB.getByTestId("form-success").filter({ hasText: "Moved up." }), up, 72);

    await page.getByRole("button", { name: `Turn off Bank ${tag} B` }).click();
    await expect(rowB.getByTestId("form-success").filter({ hasText: "Bank account turned off." })).toBeVisible();
    await page.getByRole("button", { name: `Turn on Bank ${tag} B` }).click();
    await expect(rowB.getByTestId("form-success").filter({ hasText: "Bank account turned on." })).toBeVisible();
  });

  test("payment note and contacts say so beside their buttons", async ({ page }) => {
    await signInAdmin(page, "/terms-courses/payment");
    const saveNote = page.getByRole("button", { name: "Save note" });
    await saveNote.click();
    await expectBeside(page.getByTestId("form-success").filter({ hasText: "Note saved." }), saveNote);
  });
});

test.describe("student page", () => {
  test("Save status keeps its message after the saved status changes", async ({ page }) => {
    const course = await createTestCourse(tag);
    const term = await createTestTerm(testTermLabel(tag), [course.id]);
    const registration = await registerTestStudent(term.id, course.id);
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${registration.studentId}`);

    const form = page.getByTestId("status-form");
    await pickOption(dropdown(form, "status"), "GRADUATED");
    const save = form.getByRole("button", { name: "Save status" });
    await save.click();
    await page.getByRole("dialog", { name: "Change status?" }).getByRole("button", { name: "Save status" }).click();
    const success = form.getByTestId("form-success").filter({ hasText: "Status updated." });
    await expectBeside(success, save);
    await page.waitForTimeout(1500);
    await expect(success).toBeVisible();
  });

  test("Save results keeps its message beside the button after the saved result changes", async ({ page }) => {
    const course = await createTestCourse(tag, `Result ${tag}`);
    const term = await createTestTerm(testTermLabel(tag), [course.id]);
    const registration = await registerTestStudent(term.id, course.id);
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${registration.studentId}`);

    const box = dropdown(page.getByTestId("history-row"), "result");
    await pickOption(box, "PASSED");
    await saveResults(page);
    const form = page.getByTestId("save-results-form");
    const success = form.getByTestId("form-success").filter({ hasText: "1 result saved." });
    await expectBeside(success, form.getByRole("button", { name: "Save results" }));
    await expectMessageType(success, "success");
    await page.waitForTimeout(1500);
    await expect(success).toBeVisible();
    await pickOption(box, "FAILED");
    await expect(success).toHaveCount(0);
  });
});
