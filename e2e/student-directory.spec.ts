import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import {
  createTestCourse,
  createTestStaff,
  createTestTerm,
  expectNoSidewaysScroll,
  openSidebar,
  removeTestData,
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
  status?: "ACTIVE" | "GRADUATED" | "PROSPECTIVE";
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
    await page.getByLabel("Status").selectOption("ACTIVE");
    await page.getByLabel("Course").selectOption({ label: `Bible ${tag}` });
    await page.getByLabel("Term").selectOption({ label: term.label });
    await page.getByLabel("Result").selectOption("PASSED");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(`Dn. Mulu Kassa Ayele${tag}`);

    await rows.first().click();
    await expect(page).toHaveURL(`/students/${target.id}`);
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Student directory");
  });

  test("fits a small phone without sideways scrolling", async ({ page }) => {
    await createDirectoryStudent({ firstName: "Phone", lastName: `Fit${tag}` });
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto("/students");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Student directory");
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

    await page.getByLabel("Course").selectOption({ label: `Batch Bible ${tag}` });
    await page.getByLabel("Term").selectOption({ label: term.label });
    await page.getByRole("button", { name: "Apply" }).click();

    const batch = page.getByTestId("batch-results");
    await expect(batch).toBeVisible();
    const checkboxes = page.getByTestId("batch-student-checkbox");
    await expect(checkboxes).toHaveCount(2);
    await checkboxes.nth(0).check();
    await checkboxes.nth(1).check();
    await expect(checkboxes.nth(0)).toBeChecked();
    await expect(checkboxes.nth(1)).toBeChecked();
    await page.getByTestId("batch-result").selectOption("PASSED");
    await batch.getByRole("button", { name: "Set result for selected" }).click();
    const confirm = page.getByRole("dialog").filter({ hasText: "Batch set results?" });
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(`Batch Bible ${tag}`);
    await confirm.getByRole("button", { name: "Save results" }).click();
    await expect(batch.getByTestId("form-success")).toContainText("Updated 2");

    expect((await db.registration.findFirstOrThrow({ where: { studentId: a.id } })).result).toBe("PASSED");
    expect((await db.registration.findFirstOrThrow({ where: { studentId: b.id } })).result).toBe("PASSED");
    expect((await db.registration.findFirstOrThrow({ where: { studentId: skip.id } })).result).toBe("UNSET");
  });

  test("Assistant does not see batch controls even with course and term filters", async ({ page }) => {
    const course = await createTestCourse(`${tag}As`, `Assist Batch ${tag}`);
    const term = await createTestTerm(testTermLabel(`${tag}as`), [course.id]);
    const student = await createDirectoryStudent({ firstName: "Assist", lastName: `Batch${tag}` });
    await registerStudent(student.id, term.id, course.id, "UNSET");
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await page.goto("/students");
    await page.getByLabel("Course").selectOption({ label: `Assist Batch ${tag}` });
    await page.getByLabel("Term").selectOption({ label: term.label });
    await page.getByRole("button", { name: "Apply" }).click();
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
    await statusForm.locator('select[name="status"]').selectOption("ACTIVE");
    await statusForm.getByRole("button", { name: "Save status" }).click();
    await page.getByRole("dialog", { name: "Change status?" }).getByRole("button", { name: "Save status" }).click();
    await expect(statusForm.locator('select[name="status"]')).toHaveValue("ACTIVE");
    await expect(page.getByTestId("student-page").getByText("Active").first()).toBeVisible();

    const resultForm = page.getByTestId("result-form");
    await resultForm.locator('select[name="result"]').selectOption("PASSED");
    await resultForm.getByRole("button", { name: "Save result" }).click();
    await page.getByRole("dialog", { name: "Change result?" }).getByRole("button", { name: "Save result" }).click();
    await expect(page.getByTestId("result-form")).not.toContainText("was not found");
    await expect(page.getByTestId("result-form").locator('select[name="result"]')).toHaveValue("PASSED");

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
    await expect(page.getByTestId("result-form")).toHaveCount(0);
    await expect(page.getByTestId("history-row")).toContainText("Passed");
  });

  test("Teacher sees a conflict flag after a contradictory result and can resolve it", async ({ page }) => {
    test.setTimeout(60_000);
    const bible = await createTestCourse(`${tag}B`, `Conflict Bible ${tag}`);
    const science = await createTestCourse(`${tag}S`, `Conflict Science ${tag}`);
    const firstTerm = await createTestTerm(testTermLabel(`${tag}f`), [bible.id]);
    const secondTerm = await createTestTerm(testTermLabel(`${tag}s`), [science.id]);
    const student = await createDirectoryStudent({
      firstName: "Conflict",
      lastName: `Flag${tag}`,
      status: "ACTIVE",
    });
    const first = await registerStudent(student.id, firstTerm.id, bible.id, "UNSET");
    await db.registration.update({
      where: { id: first.id },
      data: { createdAt: new Date("2025-11-01"), updatedAt: new Date("2025-11-01") },
    });
    const later = await registerStudent(student.id, secondTerm.id, science.id, "UNSET");
    await db.registration.update({
      where: { id: later.id },
      data: {
        choice: "NEXT_COURSE",
        createdAt: new Date("2026-11-01"),
        updatedAt: new Date("2026-11-01"),
      },
    });

    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${student.id}`);

    const firstRow = page.getByTestId("history-row").filter({ hasText: `Conflict Bible ${tag}` });
    await firstRow.locator('select[name="result"]').selectOption("FAILED");
    await firstRow.getByRole("button", { name: "Save result" }).click();
    await page.getByRole("dialog", { name: "Change result?" }).getByRole("button", { name: "Save result" }).click();

    await expect(page.getByTestId("conflict-list")).toBeVisible();
    await expect(page.getByTestId("conflict-flag")).toContainText(`Conflict Science ${tag}`);
    await expect(firstRow.getByTestId("history-conflict")).toContainText("result conflict");

    const resolve = page.getByTestId("resolve-conflict-form");
    await resolve.getByLabel("Resolve note (optional)").fill("Checked with registrar");
    await resolve.getByRole("button", { name: "Resolve" }).click();
    await page.getByRole("dialog", { name: "Resolve this conflict?" }).getByRole("button", { name: "Resolve" }).click();
    await expect(page.getByTestId("conflict-list")).toHaveCount(0);
  });
});
