import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import {
  createTestCourse,
  createTestStaff,
  createTestTerm,
  expectNoSidewaysScroll,
  expectTapArea,
  openSidebar,
  removeTestData,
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
    // By name: the Course filter's options may hold a course called "Result …" from a parallel test.
    await page.locator('select[name="result"]').selectOption("PASSED");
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
    await statusForm.locator('select[name="status"]').selectOption("ACTIVE");
    await statusForm.getByRole("button", { name: "Save status" }).click();
    await page.getByRole("dialog", { name: "Change status?" }).getByRole("button", { name: "Save status" }).click();
    await expect(statusForm.locator('select[name="status"]')).toHaveValue("ACTIVE");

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

test.describe("profile edit and past history", () => {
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
    await expect(form.locator('input[name="dateOfBirth"]')).toHaveAttribute("type", "date");

    await form.locator('input[name="address"]').fill("Bole, Addis Ababa");
    await form.locator('input[name="dateOfBirth"]').fill("1998-01-03");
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

    const saved = await db.student.findUniqueOrThrow({ where: { id: student.id } });
    expect(saved).toMatchObject({ firstName: "Edited", source: "CSV_IMPORT", applicationId: `APP-${tag}`, telegramChatId: `tg-${tag}` });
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
    const closedTerm = await createTestTerm(testTermLabel(`${tag}c`), [onTerm.id]);
    const openTerm = await createTestTerm(testTermLabel(`${tag}o`), [onTerm.id], { opensAt: new Date("2020-01-01T00:00:00.000Z") });
    const student = await createDirectoryStudent({ firstName: "Hist", lastName: `Add${tag}` });

    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${student.id}`);
    const form = page.getByTestId("add-history-form");

    // Open term, course missing: blocked.
    await form.locator('select[name="termId"]').selectOption(openTerm.id);
    await form.locator('select[name="courseId"]').selectOption(missing.id);
    await form.getByRole("button", { name: "Add history" }).click();
    await page.getByRole("dialog", { name: "Add course history?" }).getByRole("button", { name: "Add history" }).click();
    await expect(form.getByTestId("form-error")).toContainText(/open for registration/);
    expect(await db.termCourse.count({ where: { termId: openTerm.id } })).toBe(1);
    await expect(page.getByTestId("history-row")).toHaveCount(0);

    // Closed term, course missing: added to the term, then registered.
    await form.locator('select[name="termId"]').selectOption(closedTerm.id);
    await form.locator('select[name="courseId"]').selectOption(missing.id);
    await form.locator('select[name="result"]').selectOption("PASSED");
    await form.getByRole("button", { name: "Add history" }).click();
    await page.getByRole("dialog", { name: "Add course history?" }).getByRole("button", { name: "Add history" }).click();
    await expect(page.getByTestId("history-row")).toHaveCount(1);
    await expect(page.getByTestId("history-row")).toContainText(`Missing ${tag}`);
    await expect(page.getByTestId("history-row")).toContainText("Staff-added history");
    expect(await db.termCourse.count({ where: { termId: closedTerm.id } })).toBe(2);
    const reg = await db.registration.findFirstOrThrow({ where: { studentId: student.id } });
    expect(reg).toMatchObject({ choice: "STAFF_SELECTED", result: "PASSED", feeAmount: 1600, amountDue: 1600, paymentStatus: "NOT_SUBMITTED" });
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
  });
});
