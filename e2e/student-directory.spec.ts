import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { addisYear } from "../src/lib/date-rules";
import { PROFILE_FIELDS } from "../src/lib/student-profile-rules";
import {
  createTestCourse,
  createTestStaff,
  createTestTerm,
  currentDates,
  CHECK_WIDTHS,
  dateField,
  datesIn,
  dropdown,
  dropdownChoices,
  expectBoxesFit,
  expectDate,
  expectBeside,
  expectMessageType,
  expectNoSidewaysScroll,
  expectPicked,
  expectTapArea,
  openDropdown,
  openSidebar,
  pickDate,
  pickOption,
  removeTestData,
  saveResults,
  signInAndWait,
  signOut,
  testTag,
  testTermLabel,
} from "./helpers";

const db = new PrismaClient();

let tag: string;

test.beforeEach(() => {
  tag = testTag();
});

test.afterEach(async () => {
  const students = await db.student.findMany({
    where: { lastName: { contains: tag } },
    select: { id: true },
  });
  const studentIds = students.map((s) => s.id);
  if (studentIds.length > 0) {
    const registrations = await db.registration.findMany({
      where: { studentId: { in: studentIds } },
      select: { id: true },
    });
    const registrationIds = registrations.map((reg) => reg.id);
    if (registrationIds.length > 0) {
      await db.staffFlag.deleteMany({ where: { registrationId: { in: registrationIds } } });
    }
    await db.registration.deleteMany({ where: { studentId: { in: studentIds } } });
    await db.student.deleteMany({ where: { id: { in: studentIds } } });
  }
  await removeTestData(tag);
});

async function createDirectoryStudent(data: {
  firstName: string;
  lastName?: string;
  middleName?: string;
  title?: string;
  phone?: string;
  email?: string;
  status?: "ACTIVE" | "GRADUATED" | "PROSPECTIVE" | "WITHDRAWAL_SUBMITTED";
}) {
  return db.student.create({
    data: {
      firstName: data.firstName,
      middleName: data.middleName,
      lastName: data.lastName ?? `Dir${tag}`,
      title: data.title,
      phone: data.phone,
      email: data.email,
      status: data.status ?? "ACTIVE",
      source: "STAFF",
    },
  });
}

async function registerStudent(
  studentId: string,
  termId: string,
  courseId: string,
  result: "UNSET" | "PASSED" | "FAILED" = "UNSET",
) {
  const termCourse = await db.termCourse.findUniqueOrThrow({ where: { termId_courseId: { termId, courseId } } });
  return db.registration.create({
    data: {
      studentId,
      termId,
      termCourseId: termCourse.id,
      choice: "STAFF_SELECTED",
      result,
      feeAmount: 1600,
      amountDue: 1600,
    },
  });
}

/** On phones the dropdowns are folded behind the Filters button. */
async function openFilters(page: Page) {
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
async function chooseFilter(
  page: Page,
  name: "status" | "courseId" | "termId" | "result",
  value: string,
) {
  await openFilters(page);
  // By name: the batch bar has its own result dropdown.
  const box = dropdown(page.locator('form[method="get"]'), name);
  await expect(async () => {
    await pickOption(box, value);
    await expect(page).toHaveURL((url) => (url.searchParams.get(name) ?? "") === value, { timeout: 2000 });
  }).toPass();
  await expectPicked(box, value);
}

test.describe("student directory", () => {
  test("signed-out visits are sent to sign-in", async ({ page }) => {
    await page.goto("/students");
    await expect(page).toHaveURL(/\/\?next=/);
  });

  for (const role of ["TEACHER", "ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const) {
    test(`${role} can open the directory from the sidebar`, async ({ page }) => {
      await signInAndWait(page, await createTestStaff(role));
      const nav = await openSidebar(page);
      await expect(nav.getByTestId("nav-studentDirectory")).toBeVisible();
      await expect(nav.getByTestId("nav-resultsStatus")).toHaveCount(0);
      await nav.getByRole("link", { name: "Student directory" }).click();
      await expect(page).toHaveURL("/students");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Student directory");
    });
  }

  test("Assistant can search, filter and see paginated rows", async ({ page }) => {
    const course = await createTestCourse(`${tag}B`, `Bible ${tag}`);
    const other = await createTestCourse(`${tag}S`, `Science ${tag}`);
    const term = await createTestTerm(testTermLabel(tag), [course.id, other.id]);

    const target = await createDirectoryStudent({
      title: "Dn.",
      firstName: "Mulu",
      middleName: "Kassa",
      lastName: `Ayele${tag}`,
      phone: "+251 911-234-567",
      email: `mulu-${tag}@test.local`,
      status: "ACTIVE",
    });
    await registerStudent(target.id, term.id, course.id, "PASSED");

    await createDirectoryStudent({
      firstName: "Other",
      lastName: `Person${tag}`,
      phone: "0911000000",
      email: `other-${tag}@test.local`,
      status: "GRADUATED",
    });
    await registerStudent(
      (
        await createDirectoryStudent({
          firstName: "Science",
          lastName: `Only${tag}`,
          status: "ACTIVE",
        })
      ).id,
      term.id,
      other.id,
      "UNSET",
    );

    for (let i = 0; i < 50; i++) {
      await createDirectoryStudent({
        firstName: `Pad${String(i).padStart(2, "0")}`,
        lastName: `Page${tag}`,
      });
    }

    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto("/students");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Student directory");

    const rows = page.getByTestId("student-row");
    await expect(rows).toHaveCount(50);
    await expect(page.getByTestId("directory-page-info")).toContainText(/\d{2,}/);
    await expect(page.getByRole("navigation", { name: "Pagination" })).toBeVisible();

    await page.getByLabel("Search").fill(`Ayele${tag}`);
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(`Dn. Mulu Kassa Ayele${tag}`);
    await expect(rows.first()).toContainText(`Bible ${tag}`);
    await expect(rows.first()).toContainText("Passed");

    await page.getByLabel("Search").fill("911-234");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(rows.filter({ hasText: `Ayele${tag}` })).toHaveCount(1);

    await page.getByLabel("Search").fill("");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL("/students");
    await chooseFilter(page, "status", "ACTIVE");
    await chooseFilter(page, "courseId", course.id);
    await chooseFilter(page, "termId", term.id);
    await chooseFilter(page, "result", "PASSED");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(`Dn. Mulu Kassa Ayele${tag}`);

    await rows.first().click();
    await expect(page).toHaveURL(`/students/${target.id}`);
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Student directory");
  });

  test("dropdown filters apply on change, from page 1; search waits for Enter", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop check");
    await db.student.createMany({
      data: Array.from({ length: 51 }, (_, i) => ({
        firstName: `Auto${i}`,
        lastName: `Apply${tag}`,
        status: "ACTIVE" as const,
        source: "STAFF" as const,
      })),
    });
    await createDirectoryStudent({ firstName: "Grad", lastName: `Apply${tag}`, status: "GRADUATED" });
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto(`/students?q=Apply${tag}&page=2`);
    const rows = page.getByTestId("student-row");
    await expect(rows).toHaveCount(2);

    await chooseFilter(page, "status", "GRADUATED");
    await expect(page).toHaveURL(`/students?q=Apply${tag}&status=GRADUATED`);
    await expect(rows).toHaveCount(1);

    // Back restores the list and the dropdown.
    await page.goBack();
    await expect(page).toHaveURL(`/students?q=Apply${tag}&page=2`);
    await expectPicked(dropdown(page, "status"), "");

    // Typed search text is not used until Enter.
    await page.getByLabel("Search").fill(`Grad`);
    await chooseFilter(page, "status", "GRADUATED");
    await expect(page).toHaveURL(`/students?q=Apply${tag}&status=GRADUATED`);
    await expect(page.getByLabel("Search")).toHaveValue("Grad");
    await page.getByLabel("Search").press("Enter");
    await expect(page).toHaveURL("/students?q=Grad&status=GRADUATED");

    await page.getByRole("link", { name: "Clear" }).click();
    await expect(page).toHaveURL("/students");
    await expect(page.getByLabel("Search")).toHaveValue("");
    await expectPicked(dropdown(page, "status"), "");
  });

  test("1280px: status badge clears the latest course, whose term label shows in full", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop layout only");
    await page.setViewportSize({ width: 1280, height: 720 });
    const course = await createTestCourse(`${tag}W`, `Science and Religion ${tag}`);
    // As long as a real label, e.g. "2026-2027: Spring 3 (11-12/2026)".
    const term = await createTestTerm(testTermLabel(tag, "Spring"), [course.id]);
    const student = await createDirectoryStudent({
      firstName: "Withdrawn",
      status: "WITHDRAWAL_SUBMITTED",
      phone: "+251 911-234-567",
      email: `a-rather-long-address-${tag}@test.local`,
    });
    await registerStudent(student.id, term.id, course.id, "PASSED");
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto(`/students?q=Dir${tag}`);

    const row = page.getByTestId("student-row");
    await expect(row).toHaveCount(1);
    const badge = (await row.getByText("Withdrawal submitted").boundingBox())!;
    const cell = (await row.getByTestId("latest-course").boundingBox())!;
    expect(badge.x + badge.width).toBeLessThanOrEqual(cell.x);

    const courseLine = row.getByTestId("latest-course-name");
    const termLine = row.getByTestId("latest-course-term");
    await expect(courseLine).toHaveText(`Science and Religion ${tag}`);
    await expect(termLine).toHaveText(`${term.label} · Passed`);
    const courseBox = (await courseLine.boundingBox())!;
    const termBox = (await termLine.boundingBox())!;
    expect(termBox.y).toBeGreaterThanOrEqual(courseBox.y + courseBox.height);
    expect(courseBox.height).toBeLessThanOrEqual(20);
    expect(termBox.height).toBeLessThanOrEqual(20);
    expect(await termLine.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expectNoSidewaysScroll(page);
  });

  test("360px: filters fold behind a button that counts them", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout only");
    const course = await createTestCourse(`${tag}F`, `Fold ${tag}`);
    const term = await createTestTerm(testTermLabel(tag), [course.id]);
    const student = await createDirectoryStudent({ firstName: "Fold" });
    await registerStudent(student.id, term.id, course.id);
    await signInAndWait(page, await createTestStaff("TEACHER"));

    const firstRow = page.getByTestId("student-row").first();
    await page.goto("/students");
    await expect(page.getByRole("button", { name: "Filters", exact: true })).toBeVisible();
    await expect(firstRow).toBeInViewport({ ratio: 1 });

    await page.goto(`/students?status=ACTIVE&courseId=${course.id}`);
    const toggle = page.getByRole("button", { name: "Filters (2)", exact: true });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(dropdown(page, "status")).toBeHidden();
    await expect(firstRow).toBeInViewport({ ratio: 1 });
    await expectTapArea(toggle);
    await openFilters(page);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expectPicked(dropdown(page, "status"), "ACTIVE");
    await expectNoSidewaysScroll(page);

    // Course + term also shows the batch bar above the rows.
    await page.goto(`/students?courseId=${course.id}&termId=${term.id}`);
    await expect(page.getByTestId("batch-results")).toBeVisible();
    await expect(firstRow).toBeInViewport({ ratio: 1 });
    await expectNoSidewaysScroll(page);
  });

  test("fits a small phone without sideways scrolling", async ({ page }) => {
    await createDirectoryStudent({ firstName: "Phone", lastName: `Fit${tag}` });
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto("/students");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Student directory");
    await expectNoSidewaysScroll(page);
  });

  test("on phones Previous / Next and Edit profile fields are easy to tap", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout only");
    await db.student.createMany({
      data: Array.from({ length: 101 }, (_, i) => ({
        firstName: `Tap${String(i).padStart(3, "0")}`,
        lastName: `Page${tag}`,
        source: "STAFF" as const,
      })),
    });
    const student = await db.student.findFirstOrThrow({ where: { lastName: `Page${tag}` } });
    await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));

    await page.goto(`/students?q=Page${tag}&page=2`);
    const links = page.getByRole("navigation", { name: "Pagination" }).getByRole("link");
    await expect(links).toHaveText(["Previous", "Next"]);
    await expectTapArea(links);
    await expectNoSidewaysScroll(page);

    await page.goto(`/students/${student.id}`);
    await expectTapArea(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link"));
    await expectTapArea(page.getByTestId("profile-edit").locator("summary"));
    await expectNoSidewaysScroll(page);
  });

  test("Assistant can open a student page with and without course history", async ({ page }) => {
    const course = await createTestCourse(`${tag}P`, `Page Bible ${tag}`);
    const term = await createTestTerm(testTermLabel(`${tag}p`), [course.id]);
    const withHistory = await createDirectoryStudent({
      title: "Dn.",
      firstName: "View",
      middleName: "Only",
      lastName: `WithHist${tag}`,
      phone: "0911555666",
      email: `view-${tag}@test.local`,
      status: "ACTIVE",
    });
    await db.student.update({
      where: { id: withHistory.id },
      data: {
        gender: "Male",
        dateOfBirth: new Date("1998-01-03T00:00:00.000Z"),
        applicationId: `APP-${tag}`,
        source: "CSV_IMPORT",
        telegramChatId: `tg-${tag}`,
      },
    });
    await registerStudent(withHistory.id, term.id, course.id, "PASSED");

    const bare = await createDirectoryStudent({
      firstName: "Bare",
      lastName: `NoHist${tag}`,
    });

    await signInAndWait(page, await createTestStaff("ASSISTANT"));

    await page.goto(`/students/${withHistory.id}`);
    await expect(page.getByTestId("student-page")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Dn. View Only WithHist${tag}`);
    const profile = page.getByTestId("student-profile");
    await expect(profile).toContainText("0911555666");
    await expect(profile).toContainText(`view-${tag}@test.local`);
    await expect(profile).toContainText("3 Jan 1998");
    await expect(profile).toContainText(`APP-${tag}`);
    await expect(profile).toContainText("CSV import");
    await expect(profile).toContainText("Read-only");
    await expect(profile.getByText("Telegram")).toHaveCount(0);
    await expect(profile.getByText(`tg-${tag}`)).toHaveCount(0);
    await expect(page.getByTestId("history-row")).toHaveCount(1);
    await expect(page.getByTestId("history-row")).toContainText(`Page Bible ${tag}`);
    await expect(page.getByTestId("history-row")).toContainText("Passed");
    await expect(page.getByTestId("history-row")).toContainText("Staff-added history");
    await expect(page.getByRole("button", { name: /edit|save|change status|set result/i })).toHaveCount(0);

    await page.goto(`/students/${bare.id}`);
    await expect(page.getByTestId("history-empty")).toHaveText("No course history yet.");

    await page.goto("/students/not-a-real-student");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Student not found");
  });
});

test.describe("student change history", () => {
  test("Assistant sees a change history entry after a Teacher updates status", async ({ page }) => {
    const student = await createDirectoryStudent({
      firstName: "Audit",
      lastName: `Trail${tag}`,
      status: "PROSPECTIVE",
    });
    const teacher = await createTestStaff("TEACHER");
    await signInAndWait(page, teacher);
    await page.goto(`/students/${student.id}`);
    const statusForm = page.getByTestId("status-form");
    await pickOption(dropdown(statusForm, "status"), "ACTIVE");
    await statusForm.getByRole("button", { name: "Save status" }).click();
    await page.getByRole("dialog", { name: "Change status?" }).getByRole("button", { name: "Save status" }).click();
    await expectPicked(dropdown(statusForm, "status"), "ACTIVE");

    await signOut(page);
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto(`/students/${student.id}`);
    const history = page.getByTestId("change-history");
    await expect(history).toBeVisible();
    await expect(history.getByTestId("change-history-entry").first()).toContainText("Changed status");
    await expect(history.getByTestId("change-history-entry").first()).toContainText(teacher.name);
    await expect(history.getByRole("button", { name: /save|edit|delete|resolve/i })).toHaveCount(0);
  });
});

test.describe("batch pass/fail", () => {
  test("Teacher can batch-set Passed for two students when course and term filters are set", async ({ page }) => {
    test.setTimeout(60_000);
    const course = await createTestCourse(`${tag}Bat`, `Batch Bible ${tag}`);
    const other = await createTestCourse(`${tag}Oth`, `Other ${tag}`);
    const term = await createTestTerm(testTermLabel(`${tag}bat`), [course.id, other.id]);
    const a = await createDirectoryStudent({ firstName: "Batch", lastName: `A${tag}`, status: "ACTIVE" });
    const b = await createDirectoryStudent({ firstName: "Batch", lastName: `B${tag}`, status: "ACTIVE" });
    const skip = await createDirectoryStudent({ firstName: "Batch", lastName: `Skip${tag}`, status: "ACTIVE" });
    await registerStudent(a.id, term.id, course.id, "UNSET");
    await registerStudent(b.id, term.id, course.id, "UNSET");
    await registerStudent(skip.id, term.id, other.id, "UNSET");

    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto("/students");
    await expect(page.getByTestId("batch-results")).toHaveCount(0);

    await chooseFilter(page, "courseId", course.id);
    await chooseFilter(page, "termId", term.id);

    const batch = page.getByTestId("batch-results");
    await expect(batch).toBeVisible();
    const checkboxes = page.getByTestId("batch-student-checkbox");
    await expect(checkboxes).toHaveCount(2);
    const selectFirst = batch.getByRole("button", { name: "Select students first" });
    await expect(selectFirst).toBeDisabled();
    await checkboxes.nth(0).check();
    await expect(batch.getByRole("button", { name: "Set result for 1 selected" })).toBeEnabled();
    await checkboxes.nth(0).uncheck();
    await expect(selectFirst).toBeDisabled();
    const selectAll = page.getByTestId("batch-select-all");
    await selectAll.check();
    await expect(checkboxes.nth(0)).toBeChecked();
    await expect(checkboxes.nth(1)).toBeChecked();
    await checkboxes.nth(1).uncheck();
    await expect(selectAll).not.toBeChecked();
    await checkboxes.nth(1).check();
    await expect(selectAll).toBeChecked();
    await pickOption(page.getByTestId("batch-result"), "PASSED");
    await batch.getByRole("button", { name: "Set result for 2 selected" }).click();
    const confirm = page.getByRole("dialog").filter({ hasText: "Batch set results?" });
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(`Batch Bible ${tag}`);
    await expect(confirm).toContainText("2 selected students");
    await confirm.getByRole("button", { name: "Save results" }).click();
    await expect(batch.getByTestId("form-success")).toContainText("Updated 2");
    await expect(page.getByTestId("row-result")).toHaveText([/Passed$/, /Passed$/]);
    await expect(selectFirst).toBeDisabled();

    expect((await db.registration.findFirstOrThrow({ where: { studentId: a.id } })).result).toBe("PASSED");
    expect((await db.registration.findFirstOrThrow({ where: { studentId: b.id } })).result).toBe("PASSED");
    expect((await db.registration.findFirstOrThrow({ where: { studentId: skip.id } })).result).toBe("UNSET");
  });

  test("batch mode shows the result in the filtered course and term, on one aligned bar", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop layout only");
    await page.setViewportSize({ width: 1280, height: 720 });
    const course = await createTestCourse(`${tag}Col`, `Column Bible ${tag}`);
    const later = await createTestCourse(`${tag}Lat`, `Later ${tag}`);
    const term = await createTestTerm(testTermLabel(`${tag}col`), [course.id], datesIn(2020));
    const laterTerm = await createTestTerm(testTermLabel(`${tag}lat`, "Spring"), [later.id], datesIn(2021));
    const results = { Ann: "UNSET", Ben: "PASSED", Cal: "FAILED" } as const;
    for (const [firstName, result] of Object.entries(results)) {
      const student = await createDirectoryStudent({ firstName });
      await registerStudent(student.id, term.id, course.id, result);
      await registerStudent(student.id, laterTerm.id, later.id);
    }
    await signInAndWait(page, await createTestStaff("TEACHER"));

    const header = page.getByTestId("directory-columns");
    await page.goto(`/students?courseId=${course.id}`);
    await expect(page.getByTestId("student-row")).toHaveCount(3);
    await expect(header).toContainText("Latest course");
    await expect(page.getByTestId("latest-course").first()).toContainText(`Later ${tag}`);

    await chooseFilter(page, "termId", term.id);
    await expect(header).toContainText(`Result in Column Bible ${tag} · ${term.label}`);
    await expect(header).not.toContainText("Latest course");
    const resultOf = (name: string) =>
      page.getByTestId("student-row").filter({ hasText: `${name} Dir${tag}` }).getByTestId("row-result");
    await expect(resultOf("Ann")).toHaveText(/Not set$/);
    await expect(resultOf("Ben")).toHaveText(/Passed$/);
    await expect(resultOf("Cal")).toHaveText(/Failed$/);

    const bar = page.getByTestId("batch-results");
    const tick = (await page.getByTestId("batch-select-all").boundingBox())!;
    const boxes = [
      (await page.getByTestId("batch-select-all-control").boundingBox())!,
      (await page.getByTestId("batch-result").boundingBox())!,
      (await bar.getByRole("button", { name: "Select students first" }).boundingBox())!,
    ];
    const tops = boxes.map((box) => box.y);
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(4);
    expect(Math.abs(tick.y + tick.height / 2 - (boxes[1].y + boxes[1].height / 2))).toBeLessThanOrEqual(4);
  });

  test("Assistant does not see batch controls even with course and term filters", async ({ page }) => {
    const course = await createTestCourse(`${tag}As`, `Assist Batch ${tag}`);
    const term = await createTestTerm(testTermLabel(`${tag}as`), [course.id]);
    const student = await createDirectoryStudent({ firstName: "Assist", lastName: `Batch${tag}` });
    await registerStudent(student.id, term.id, course.id, "UNSET");
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto("/students");
    await chooseFilter(page, "courseId", course.id);
    await chooseFilter(page, "termId", term.id);
    await expect(page.getByTestId("batch-results")).toHaveCount(0);
    await expect(page.getByTestId("student-row").first()).toBeVisible();
  });
});

test.describe("staff home directory link", () => {
  test("home shows Student directory for an Assistant", async ({ page }) => {
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await expect(page.getByTestId("section-studentDirectory")).toContainText("Student directory");
    await expect(page.getByTestId("section-resultsStatus")).toHaveCount(0);
    await page.getByTestId("section-studentDirectory").getByRole("link").click();
    await expect(page).toHaveURL("/students");
  });
});

test.describe("student status and result", () => {
  test("Teacher can change status and result with confirm", async ({ page }) => {
    test.setTimeout(60_000);
    const course = await createTestCourse(`${tag}R`, `Result Bible ${tag}`);
    const term = await createTestTerm(testTermLabel(`${tag}r`), [course.id]);
    const student = await createDirectoryStudent({
      firstName: "Grade",
      lastName: `Me${tag}`,
      status: "PROSPECTIVE",
    });
    await registerStudent(student.id, term.id, course.id, "UNSET");

    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${student.id}`);

    const statusForm = page.getByTestId("status-form");
    await expect(statusForm).toBeVisible();
    await pickOption(dropdown(statusForm, "status"), "ACTIVE");
    await statusForm.getByRole("button", { name: "Save status" }).click();
    await page.getByRole("dialog", { name: "Change status?" }).getByRole("button", { name: "Save status" }).click();
    await expectPicked(dropdown(statusForm, "status"), "ACTIVE");
    await expect(page.getByTestId("student-page").getByText("Active").first()).toBeVisible();

    const result = dropdown(page.getByTestId("history-row"), "result");
    await pickOption(result, "PASSED");
    await saveResults(page);
    await expect(page.getByTestId("save-results-form").getByTestId("form-success")).toHaveText("1 result saved.");
    await expectPicked(result, "PASSED");

    expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).status).toBe("ACTIVE");
    await expect
      .poll(async () => (await db.registration.findFirstOrThrow({ where: { studentId: student.id } })).result)
      .toBe("PASSED");
  });

  test("Assistant cannot see status or result edit controls", async ({ page }) => {
    const course = await createTestCourse(`${tag}A`, `Assist Bible ${tag}`);
    const term = await createTestTerm(testTermLabel(`${tag}a`), [course.id]);
    const student = await createDirectoryStudent({
      firstName: "View",
      lastName: `OnlyEdit${tag}`,
      status: "ACTIVE",
    });
    await registerStudent(student.id, term.id, course.id, "PASSED");

    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("status-form")).toHaveCount(0);
    await expect(page.getByTestId("save-results-form")).toHaveCount(0);
    await expect(dropdown(page.getByTestId("history-row"), "result")).toHaveCount(0);
    await expect(page.getByTestId("history-row")).toContainText("Passed");
  });

  test("Assistant sees a conflict warning without the Mark as checked button", async ({ page }) => {
    const course = await createTestCourse(`${tag}A`, `Warn Bible ${tag}`);
    const term = await createTestTerm(testTermLabel(`${tag}w`), [course.id]);
    const student = await createDirectoryStudent({ firstName: "Warn", lastName: `Only${tag}`, status: "ACTIVE" });
    const registration = await registerStudent(student.id, term.id, course.id, "FAILED");
    await db.staffFlag.create({
      data: { type: "RESULT_CONFLICT", registrationId: registration.id, note: `Later course no longer fits ${tag}` },
    });

    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto(`/students/${student.id}`);
    const flag = page.getByTestId("conflict-flag");
    await expectMessageType(flag, "warning");
    await expect(flag).toContainText(`Later course no longer fits ${tag}`);
    await expect(page.getByTestId("conflict-list").getByRole("button")).toHaveCount(0);
  });

  test("Teacher sees a conflict warning after a contradictory result and marks it as checked", async ({ page }) => {
    test.setTimeout(60_000);
    const bible = await createTestCourse(`${tag}B`, `Conflict Bible ${tag}`);
    const science = await createTestCourse(`${tag}S`, `Conflict Science ${tag}`);
    const firstTerm = await createTestTerm(testTermLabel(`${tag}f`), [bible.id], datesIn(2020));
    const secondTerm = await createTestTerm(testTermLabel(`${tag}s`), [science.id], datesIn(2021));
    const student = await createDirectoryStudent({
      firstName: "Conflict",
      lastName: `Flag${tag}`,
      status: "ACTIVE",
    });
    // Added in the wrong order: the later term decides, not the later row.
    const later = await registerStudent(student.id, secondTerm.id, science.id, "UNSET");
    await db.registration.update({ where: { id: later.id }, data: { choice: "NEXT_COURSE" } });
    await registerStudent(student.id, firstTerm.id, bible.id, "UNSET");

    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${student.id}`);

    const rows = page.getByTestId("history-row");
    await expect(rows).toContainText([`Conflict Science ${tag}`, `Conflict Bible ${tag}`]);
    const firstRow = rows.filter({ hasText: `Conflict Bible ${tag}` });
    await pickOption(dropdown(firstRow, "result"), "FAILED");
    await saveResults(page);

    await expect(page.getByTestId("conflict-list")).toBeVisible();
    const flag = page.getByTestId("conflict-flag");
    await expect(flag).toContainText(`Conflict Science ${tag}`);
    await expectMessageType(flag, "warning");
    await expect(firstRow.getByTestId("history-conflict")).toContainText("result conflict");
    // The row that was just edited stays where its term puts it.
    await expect(rows).toContainText([`Conflict Science ${tag}`, `Conflict Bible ${tag}`]);

    const form = flag.getByTestId("mark-checked-form");
    const button = form.getByRole("button", { name: "Mark as checked" });
    await expectBeside(form.getByTestId("mark-checked-hint"), button);
    await expect(form.getByTestId("mark-checked-hint")).toHaveText(
      "This only removes the reminder. It doesn't change the registration or message the student.",
    );
    await expect(form.getByLabel("Note (optional)")).toHaveCount(0);
    await form.getByRole("button", { name: "Add a note" }).click();
    await form.getByLabel("Note (optional)").fill("Checked with registrar");
    await button.click();
    await page
      .getByRole("dialog", { name: "Mark this result conflict as checked?" })
      .getByRole("button", { name: "Mark as checked" })
      .click();
    await expect(page.getByTestId("conflict-list")).toHaveCount(0);
    // The flag is gone, so its message shows at the top of its section.
    const resolved = page.getByTestId("flags-message").getByTestId("form-success");
    await expect(resolved).toHaveText("Result conflict marked as checked.");
    await expect(resolved).toBeInViewport();
    const saved = await db.staffFlag.findFirstOrThrow({
      where: { registration: { studentId: student.id }, type: "RESULT_CONFLICT" },
    });
    expect(saved).toMatchObject({ resolved: true, note: expect.stringContaining("Resolved: Checked with registrar") });
    await page.reload();
    await expect(page.getByTestId("change-history")).toContainText("Marked a result conflict as checked");
  });
});

test.describe("profile edit and past history", () => {
  test("date of birth is fully readable at every width, blank or filled", async ({ page, isMobile }) => {
    test.skip(isMobile, "Checks every width itself, from 360px up.");
    const student = await createDirectoryStudent({ firstName: "Born", lastName: `Wide${tag}`, phone: "0911000222" });
    await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
    await page.goto(`/students/${student.id}`);
    await page.getByTestId("profile-edit").getByText("Edit profile fields").click();
    const form = page.getByTestId("profile-form");
    for (const iso of ["", "1998-05-31"]) {
      await pickDate(form, "Date of birth", iso);
      for (const width of CHECK_WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await expectBoxesFit(form);
        await expectNoSidewaysScroll(page);
      }
    }
  });

  test("Super Admin edits the profile; source and application id stay read-only", async ({ page }) => {
    test.setTimeout(60_000);
    const student = await createDirectoryStudent({ firstName: "Edit", lastName: `Me${tag}`, phone: "0911000111" });
    await db.student.update({
      where: { id: student.id },
      data: { source: "CSV_IMPORT", applicationId: `APP-${tag}`, telegramChatId: `tg-${tag}` },
    });

    await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
    await page.goto(`/students/${student.id}`);
    await page.getByTestId("profile-edit").getByText("Edit profile fields").click();
    const form = page.getByTestId("profile-form");
    await expect(form.locator('[name="source"], [name="applicationId"], [name*="telegram" i]')).toHaveCount(0);
    await expect(form.locator('input[type="date"]')).toHaveCount(0);
    // Years from 15 to 100 years ago, newest first.
    const thisYear = addisYear(new Date());
    await expect(form.locator("select")).toHaveCount(0);
    const birthYears = await dropdownChoices(dateField(form, "Date of birth").year);
    expect(birthYears).toHaveLength(87);
    expect(birthYears[1]).toBe(String(thisYear - 15));
    expect(birthYears.at(-1)).toBe(String(thisYear - 100));

    await form.locator('input[name="address"]').fill("Bole, Addis Ababa");
    await pickDate(form, "Date of birth", "1998-01-03");
    await form.locator('input[name="firstName"]').fill("");
    await form.getByRole("button", { name: "Save profile" }).click();
    // The browser blocks an empty required first name.
    await expect.poll(() => db.student.findUniqueOrThrow({ where: { id: student.id } }).then((s) => s.address)).toBeNull();

    await form.locator('input[name="firstName"]').fill("Edited");
    await form.getByRole("button", { name: "Save profile" }).click();
    await expect(form.getByTestId("form-success")).toHaveText(/Profile saved/);
    await expect(page.getByTestId("student-profile")).toContainText("Bole, Addis Ababa");
    await expect(page.getByTestId("student-profile")).toContainText("3 Jan 1998");
    await expect(page.getByTestId("student-profile")).toContainText("Edited");
    await expectDate(form, "Date of birth", "1998-01-03");

    const saved = await db.student.findUniqueOrThrow({ where: { id: student.id } });
    expect(saved).toMatchObject({ firstName: "Edited", source: "CSV_IMPORT", applicationId: `APP-${tag}`, telegramChatId: `tg-${tag}` });
    expect(saved.dateOfBirth).toEqual(new Date("1998-01-03T00:00:00Z"));

    await page.reload();
    await page.getByTestId("profile-edit").getByText("Edit profile fields").click();
    await expectDate(form, "Date of birth", "1998-01-03");
    await expectNoSidewaysScroll(page);

    // The blank choice clears it; a day the month doesn't have is refused.
    await pickDate(form, "Date of birth", "1998-02-30");
    await expect(form.getByTestId("date-problem")).toHaveText("30 Feb 1998 isn't a real date.");
    await pickOption(dateField(form, "Date of birth").day, "");
    await expectDate(form, "Date of birth", "");
    await form.getByRole("button", { name: "Save profile" }).click();
    await expect(form.getByTestId("form-success")).toHaveText(/Profile saved/);
    await expect.poll(() => db.student.findUniqueOrThrow({ where: { id: student.id } }).then((s) => s.dateOfBirth)).toBeNull();
    await page.reload();
    await page.getByTestId("profile-edit").getByText("Edit profile fields").click();
    await expectDate(form, "Date of birth", "");
  });

  test("a phone another student has is warned about by name, and saves after Save anyway", async ({ page }) => {
    test.setTimeout(60_000);
    const other = await createDirectoryStudent({ firstName: "Abel", lastName: `Other${tag}`, phone: "+251 911-777-888" });
    const student = await createDirectoryStudent({ firstName: "Dup", lastName: `Me${tag}`, phone: "0911000222" });

    await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
    await page.goto(`/students/${student.id}`);
    await page.getByTestId("profile-edit").getByText("Edit profile fields").click();
    const form = page.getByTestId("profile-form");
    await form.locator('input[name="phone"]').fill("251911777888");
    await form.getByRole("button", { name: "Save profile" }).click();

    const warning = form.getByTestId("form-warning");
    await expect(warning).toContainText(`Abel Other${tag}`);
    await expect(warning.getByRole("link", { name: `Abel Other${tag}` })).toHaveAttribute("href", `/students/${other.id}`);
    expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).phone).toBe("0911000222");

    await warning.getByRole("button", { name: "Save anyway" }).click();
    await expect(form.getByTestId("form-success")).toHaveText(/Profile saved/);
    expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).phone).toBe("251911777888");
  });

  for (const role of ["TEACHER", "ASSISTANT", "ADMIN"] as const) {
    test(`${role} has no profile edit`, async ({ page }) => {
      const student = await createDirectoryStudent({ firstName: "NoEdit", lastName: `Me${tag}` });
      await signInAndWait(page, await createTestStaff(role));
      await page.goto(`/students/${student.id}`);
      await expect(page.getByTestId("student-profile")).toBeVisible();
      await expect(page.getByTestId("profile-edit")).toHaveCount(0);
      await expect(page.getByTestId("profile-form")).toHaveCount(0);
    });
  }

  test("Assistant sees no add or delete history controls", async ({ page }) => {
    const course = await createTestCourse(`${tag}A`, `Assist ${tag}`);
    const term = await createTestTerm(testTermLabel(`${tag}a`), [course.id]);
    const student = await createDirectoryStudent({ firstName: "View", lastName: `Only${tag}` });
    await registerStudent(student.id, term.id, course.id);
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("add-history-form")).toHaveCount(0);
    await expect(page.getByTestId("delete-history-form")).toHaveCount(0);
  });

  test("Teacher adds history, auto-adds the course on a closed term, and is blocked on an open term", async ({ page }) => {
    test.setTimeout(90_000);
    const onTerm = await createTestCourse(`${tag}O`, `OnTerm ${tag}`);
    const missing = await createTestCourse(`${tag}M`, `Missing ${tag}`);
    const closedTerm = await createTestTerm(testTermLabel(`${tag}c`), [onTerm.id], datesIn(2020));
    const openTerm = await createTestTerm(testTermLabel(`${tag}o`), [onTerm.id], {
      ...currentDates(),
      opensAt: new Date("2020-01-01T00:00:00.000Z"),
    });
    const student = await createDirectoryStudent({ firstName: "Hist", lastName: `Add${tag}` });

    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${student.id}`);
    const form = page.getByTestId("add-history-form");

    // Open term, course missing: blocked.
    await pickOption(dropdown(form, "termId"), openTerm.id);
    await pickOption(dropdown(form, "courseId"), missing.id);
    await form.getByRole("button", { name: "Add history" }).click();
    await page.getByRole("dialog", { name: "Add course history?" }).getByRole("button", { name: "Add history" }).click();
    await expect(form.getByTestId("form-error")).toContainText(/open for registration/);
    expect(await db.termCourse.count({ where: { termId: openTerm.id } })).toBe(1);
    await expect(page.getByTestId("history-row")).toHaveCount(0);

    // Closed term, course missing: added to the term, then registered.
    await pickOption(dropdown(form, "termId"), closedTerm.id);
    await pickOption(dropdown(form, "courseId"), missing.id);
    await pickOption(dropdown(form, "result"), "PASSED");
    await form.getByRole("button", { name: "Add history" }).click();
    await page.getByRole("dialog", { name: "Add course history?" }).getByRole("button", { name: "Add history" }).click();
    await expect(page.getByTestId("history-row")).toHaveCount(1);
    await expect(page.getByTestId("history-row")).toContainText(`Missing ${tag}`);
    await expect(page.getByTestId("history-row")).toContainText("Staff-added history");
    expect(await db.termCourse.count({ where: { termId: closedTerm.id } })).toBe(2);
    const reg = await db.registration.findFirstOrThrow({ where: { studentId: student.id } });
    expect(reg).toMatchObject({ choice: "STAFF_SELECTED", result: "PASSED", feeAmount: 1600, amountDue: 1600, paymentStatus: "NOT_SUBMITTED" });
  });

  test("Add past course history offers only terms that have started; the Term filter offers all, upcoming last", async ({ page }) => {
    const term = (letter: string, dates = {}) => createTestTerm(testTermLabel(`${tag}${letter}`), [], dates);
    const upcoming = await term("up");
    const older = await term("old", datesIn(2020));
    const newer = await term("new", datesIn(2021));
    const current = await term("cur", currentDates());
    const student = await createDirectoryStudent({ firstName: "Terms", lastName: `Offered${tag}` });
    await signInAndWait(page, await createTestStaff("TEACHER"));

    await page.goto(`/students/${student.id}`);
    await expect(page.getByText("can add a past course for any term that has started.")).toBeVisible();
    await expect(page.getByText("Newest term first.")).toBeVisible();
    const offered = await openDropdown(dropdown(page.getByTestId("add-history-form"), "termId"));
    await expect(offered.getByRole("option").filter({ hasText: tag })).toHaveText([current, newer, older].map((t) => t.label));

    await page.goto("/students");
    await openFilters(page);
    const filter = await openDropdown(dropdown(page, "termId"));
    await expect(filter.getByRole("option").filter({ hasText: tag })).toHaveText(
      [current, newer, older, upcoming].map((t) => t.label),
    );
  });

  test("Teacher deletes a staff-added row but cannot delete a student-form row", async ({ page }) => {
    test.setTimeout(60_000);
    const course = await createTestCourse(`${tag}D`, `Del ${tag}`);
    const other = await createTestCourse(`${tag}E`, `Keep ${tag}`);
    const t1 = await createTestTerm(testTermLabel(`${tag}d1`), [course.id]);
    const t2 = await createTestTerm(testTermLabel(`${tag}d2`), [other.id]);
    const student = await createDirectoryStudent({ firstName: "Del", lastName: `Hist${tag}` });
    await registerStudent(student.id, t1.id, course.id); // STAFF_SELECTED
    const termCourse = await db.termCourse.findUniqueOrThrow({ where: { termId_courseId: { termId: t2.id, courseId: other.id } } });
    await db.registration.create({
      data: { studentId: student.id, termId: t2.id, termCourseId: termCourse.id, choice: "NEW_STUDENT", feeAmount: 1600, amountDue: 1600 },
    });

    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${student.id}`);
    await expect(page.getByTestId("history-row")).toHaveCount(2);
    await expect(page.getByTestId("delete-history-form")).toHaveCount(1);

    const row = page.getByTestId("history-row").filter({ hasText: `Del ${tag}` });
    await row.getByRole("button", { name: "Delete row" }).click();
    await page.getByRole("dialog", { name: "Delete this history row?" }).getByRole("button", { name: "Delete row" }).click();
    await expect(page.getByTestId("history-row")).toHaveCount(1);
    await expect(page.getByTestId("history-row")).toContainText(`Keep ${tag}`);
    await expect(page.getByTestId("delete-history-form")).toHaveCount(0);
    expect(await db.registration.count({ where: { studentId: student.id } })).toBe(1);
    // The row is gone, so its message shows at the top of Course history.
    const deleted = page.getByTestId("history-message").getByTestId("form-success");
    await expect(deleted).toHaveText("History row deleted.");
    await expect(deleted).toBeInViewport();
  });
});

test.describe("student page layout", () => {
  /** A student with a real-looking term and course, and one flag of each kind. */
  async function setup(contact: { phone?: string; email?: string } = {}) {
    const course = await createTestCourse(`${tag}-ETHM-502`, `Science and Religion ${tag}`);
    const term = await createTestTerm(testTermLabel(tag, "Spring"), [course.id], datesIn(2020));
    const student = await createDirectoryStudent({ firstName: "Layout", ...contact });
    const registration = await registerStudent(student.id, term.id, course.id, "PASSED");
    await db.staffFlag.createMany({
      data: [
        { type: "RESULT_CONFLICT", registrationId: registration.id },
        { type: "SPONSORSHIP_CLAIM_MISMATCH", registrationId: registration.id },
      ],
    });
    return { course, term, student };
  }

  for (const role of ["TEACHER", "SUPER_ADMIN"] as const) {
    test(`${role} sees the sections with the daily work first, and no "Teacher+"`, async ({ page }) => {
      const { student } = await setup();
      await signInAndWait(page, await createTestStaff(role));
      await page.goto(`/students/${student.id}`);
      const studentPage = page.getByTestId("student-page");
      await expect(studentPage.getByRole("heading", { level: 2 })).toHaveText([
        "Result conflicts",
        "Scholarship claims",
        "Course history",
        "Status",
        "Add past course history",
        "Profile",
        ...(role === "SUPER_ADMIN" ? ["Edit profile"] : []),
        "Change history",
      ]);
      await expect(studentPage).not.toContainText("Teacher+");
      await expect(studentPage.getByText(/^Teachers, Admins and Super Admins can/)).toHaveCount(2);
      await expectNoSidewaysScroll(page);
    });
  }

  test("the header shows status, phone and email, or Not on file", async ({ page, isMobile }) => {
    if (!isMobile) await page.setViewportSize({ width: 1280, height: 720 });
    const email = `a-rather-long-address-for-a-phone-${tag}@test.local`;
    const { student } = await setup({ phone: "+251 911-234-567", email });
    const bare = await createDirectoryStudent({ firstName: "Bare" });
    await signInAndWait(page, await createTestStaff("ASSISTANT"));

    await page.goto(`/students/${student.id}`);
    const contact = page.getByTestId("student-contact");
    await expect(contact.locator("dd")).toHaveText(["+251 911-234-567", email]);
    await expect(contact).toBeInViewport({ ratio: 1 });
    const status = page.getByTestId("student-page").getByText("Active", { exact: true }).first();
    await expect(status).toBeInViewport({ ratio: 1 });
    expect((await status.boundingBox())!.y).toBeLessThan((await contact.boundingBox())!.y);
    await expectNoSidewaysScroll(page);

    await page.goto(`/students/${bare.id}`);
    await expect(contact.locator("dd")).toHaveText(["Not on file", "Not on file"]);
  });

  test("the profile shows only what is known; the edit form still has every field", async ({ page, isMobile }) => {
    if (!isMobile) await page.setViewportSize({ width: 1280, height: 720 });
    const bare = await createDirectoryStudent({ firstName: "Bare" });
    // Blank text counts as empty too.
    await db.student.update({ where: { id: bare.id }, data: { address: "  ", education: "BA" } });
    await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
    await page.goto(`/students/${bare.id}`);

    const profile = page.getByTestId("student-profile");
    await expect(profile.locator("dt")).toHaveText([
      "First name",
      "Last name",
      "Phone",
      "Email",
      "Education",
      "Status",
      /^Source/,
    ]);
    await expect(profile.locator("dd")).toHaveText([
      "Bare",
      `Dir${tag}`,
      "Not on file",
      "Not on file",
      "BA",
      "Active",
      "Staff",
    ]);
    await expect(page.getByTestId("student-page")).not.toContainText("—");

    await page.getByTestId("profile-edit").getByText("Edit profile fields").click();
    const form = page.getByTestId("profile-form");
    for (const field of PROFILE_FIELDS) await expect(form.locator(`[name="${field}"]`), field).toHaveCount(1);
    await expectNoSidewaysScroll(page);
  });

  test("the directory list says when a phone or email is not on file", async ({ page, isMobile }) => {
    if (!isMobile) await page.setViewportSize({ width: 1280, height: 720 });
    await createDirectoryStudent({ firstName: "Bare" });
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto(`/students?q=Dir${tag}`);
    for (const [cell, label] of [
      ["row-phone", "Phone"],
      ["row-email", "Email"],
    ]) {
      // Phones have no column headers, so the row names the missing field.
      await expect(page.getByTestId(cell)).toHaveText(`${label}: Not on file`);
      const name = (await page.getByTestId(cell).getByText(`${label}:`).boundingBox())!;
      if (isMobile) expect(name.width).toBeGreaterThan(10);
      else expect(name.width).toBeLessThanOrEqual(1);
    }
    await expectNoSidewaysScroll(page);
  });

  test("1280px: course history is full width, with whole labels named once", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop layout only");
    await page.setViewportSize({ width: 1280, height: 720 });
    const { course, term, student } = await setup();
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${student.id}`);

    const table = page.getByTestId("course-history");
    const row = page.getByTestId("history-row");
    // The column header names the field; the rows don't repeat it.
    await expect(row.getByRole("combobox", { name: `Result for ${course.nameEn}` })).toBeVisible();
    await expect(table.getByText("Result", { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(row.getByText("Result", { exact: true }).filter({ visible: true })).toHaveCount(0);

    const content = (await page.getByTestId("student-page").boundingBox())!;
    expect(Math.abs((await table.boundingBox())!.width - content.width)).toBeLessThanOrEqual(1);
    for (const text of [term.label, course.code]) {
      const line = row.getByText(text, { exact: true });
      expect((await line.boundingBox())!.height, text).toBeLessThanOrEqual(20);
      expect(await line.evaluate((el) => el.scrollWidth <= el.clientWidth), text).toBe(true);
    }
    await expectNoSidewaysScroll(page);
  });

  test("1280px: Add past course history shows the chosen term and course in full", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop layout only");
    await page.setViewportSize({ width: 1280, height: 720 });
    const { course, term, student } = await setup();
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${student.id}`);

    const form = page.getByTestId("add-history-form");
    for (const [name, value] of [
      ["termId", term.id],
      ["courseId", course.id],
    ]) {
      const box = dropdown(form, name);
      await pickOption(box, value);
      const text = box.locator("span").first();
      expect(await text.evaluate((el) => el.scrollWidth <= el.clientWidth), name).toBe(true);
    }
  });

  test("360px: every history row labels its fields", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout only");
    const { student } = await setup();
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${student.id}`);
    const row = page.getByTestId("history-row");
    for (const label of ["Term", "Course", "Result", "Choice"]) {
      await expect(row.getByText(label, { exact: true })).toBeVisible();
    }
    await expectNoSidewaysScroll(page);
  });
});
