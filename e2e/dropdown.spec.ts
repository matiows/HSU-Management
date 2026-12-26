import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  createTestCourse,
  createTestStaff,
  createTestTerm,
  dropdown,
  expectNoSidewaysScroll,
  expectPicked,
  findStaffByEmail,
  openDropdown,
  pickOption,
  registerTestStudent,
  removeTestData,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";

/** The list is fully on screen and nothing (table, panel, popup, bar) covers or cuts it. */
async function expectListWhole(list: Locator) {
  const covered = await list.evaluate((el) => {
    const box = el.getBoundingClientRect();
    if (box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth) return "off screen";
    for (const x of [box.left + 6, box.right - 6])
      for (const y of [box.top + 6, box.bottom - 6])
        if (!el.contains(document.elementFromPoint(x, y))) return `covered at ${x},${y}`;
    return "";
  });
  expect(covered).toBe("");
}

/** On phones the filters are folded behind a button. */
async function openFilters(page: Page) {
  const toggle = page.getByRole("button", { name: /^Filters/ });
  if (!(await toggle.isVisible())) return;
  await expect(async () => {
    if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
    await expect(dropdown(page, "status")).toBeVisible({ timeout: 500 });
  }).toPass();
}

/** Nothing on the page is the browser's own dropdown. */
async function expectNoNativeDropdown(page: Page) {
  await expect(page.locator("select")).toHaveCount(0);
}

const focusedOption = (page: Page) => page.locator('[role="option"]:focus');

test.describe("our own dropdown", () => {
  const tags: string[] = [];
  test.afterEach(async () => {
    while (tags.length) await removeTestData(tags.pop()!);
  });

  async function studentPage(page: Page) {
    const tag = testTag();
    tags.push(tag);
    const course = await createTestCourse(tag);
    const term = await createTestTerm(testTermLabel(tag), [course.id]);
    const { studentId } = await registerTestStudent(term.id, course.id);
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto(`/students/${studentId}`);
    return { course, term, studentId };
  }

  test("looks: plain white list, chosen row marked, arrow as far in as the text", async ({ page, isMobile }) => {
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto("/students?status=ACTIVE");
    await expectNoNativeDropdown(page);
    await openFilters(page);

    const box = dropdown(page, "status");
    const inset = await box.evaluate((el) => {
      const outer = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el.querySelector("span")!);
      return {
        text: range.getBoundingClientRect().left - outer.left,
        arrow: outer.right - el.querySelector("svg path")!.getBoundingClientRect().right,
      };
    });
    expect(Math.abs(inset.text - inset.arrow)).toBeLessThanOrEqual(1.5);

    const list = await openDropdown(box);
    await expect(list).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(list).toHaveCSS("backdrop-filter", "none");
    await expect(list).toHaveCSS("opacity", "1");
    const chosen = list.getByRole("option", { selected: true });
    await expect(chosen).toHaveText("Active");
    await expect(chosen.locator("svg")).toBeVisible();
    await expect(list.locator("svg")).toHaveCount(1);
    await expect(chosen).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    for (const row of await list.getByRole("option").all()) {
      expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(isMobile ? 44 : 32);
    }
    await expectListWhole(list);
    await expectNoSidewaysScroll(page);
  });

  test("opens below, and above when there is no room", async ({ page }) => {
    await studentPage(page);
    const box = dropdown(page.getByTestId("add-history-form"), "result");
    const place = async (block: ScrollLogicalPosition) => {
      await box.evaluate((el, at) => el.scrollIntoView({ block: at }), block);
      const list = await openDropdown(box);
      await expectListWhole(list);
      const [listBox, boxBox] = [(await list.boundingBox())!, (await box.boundingBox())!];
      await page.keyboard.press("Escape");
      await expect(list).toBeHidden();
      return listBox.y > boxBox.y ? "below" : "above";
    };
    expect(await place("center")).toBe("below");
    expect(await place("end")).toBe("above");
  });

  test("a long list scrolls inside itself and opens at the chosen row", async ({ page }) => {
    const tag = testTag();
    tags.push(tag);
    for (let i = 0; i < 12; i++) await createTestTerm(testTermLabel(tag, "Fall", i), []);
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto("/students");
    await openFilters(page);
    const box = dropdown(page, "termId");
    const list = await openDropdown(box);
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expectListWhole(list);
    await page.keyboard.press("End");
    const last = list.getByRole("option").last();
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport();
    // Choose this test's own last term: the very last one may be another test's, gone by the next page.
    const own = list.getByRole("option").filter({ hasText: tag }).last();
    const value = (await own.getAttribute("data-value"))!;
    await own.click();
    await expect(page).toHaveURL((url) => url.searchParams.get("termId") === value);
    await openFilters(page);
    await openDropdown(box);
    await expect(list.getByRole("option", { selected: true })).toBeInViewport();
  });

  test("inside a table the list isn't cut off", async ({ page }) => {
    const { course } = await studentPage(page);
    const box = page.getByRole("combobox", { name: `Result for ${course.nameEn}` });
    await expect(box).toBeVisible();
    
    const list = await openDropdown(box);
    await expectListWhole(list);
    await expectNoSidewaysScroll(page);
  });

  test("keyboard: open, arrows, type to find, Enter, Escape, Tab", async ({ page }) => {
    await studentPage(page);
    const box = page.getByTestId("status-form").getByRole("combobox", { name: "Status", exact: true });
    const list = page.getByTestId("dropdown-list");
    const before = (await box.getAttribute("data-value"))!;
    const options = async () => list.getByRole("option").allTextContents();

    // The first open waits until the page is interactive.
    await openDropdown(box);
    await page.keyboard.press("Escape");
    await expect(box).toBeFocused();
    for (const key of ["Enter", "Space", "ArrowDown"]) {
      await page.keyboard.press(key);
      await expect(list).toBeVisible();
      await expect(box).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press("Escape");
      await expect(list).toBeHidden();
      await expect(box).toBeFocused();
    }
    await expectPicked(box, before);

    await page.keyboard.press("Enter");
    await expect(focusedOption(page)).toHaveAttribute("aria-selected", "true");
    const labels = await options();
    await page.keyboard.press("Home");
    await expect(focusedOption(page)).toHaveText(labels[0]);
    await page.keyboard.press("ArrowDown");
    await expect(focusedOption(page)).toHaveText(labels[1]);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.type("grad");
    await expect(focusedOption(page)).toHaveText("Graduated");
    await page.keyboard.press("Enter");
    await expect(list).toBeHidden();
    await expect(box).toBeFocused();
    await expectPicked(box, "GRADUATED");

    // Tab leaves the list, closes it and changes nothing.
    await page.keyboard.press("Enter");
    await expect(focusedOption(page)).toHaveText("Graduated");
    await page.keyboard.press("Home");
    await expect(focusedOption(page)).toHaveText(labels[0]);
    await page.keyboard.press("Tab");
    await expect(list).toBeHidden();
    await expectPicked(box, "GRADUATED");
    await expect(page.getByRole("button", { name: "Save status" }).first()).toBeFocused();
  });

  test("named for screen readers before any script runs; clicking the label goes to the box", async ({ page, browser }) => {
    const { course } = await studentPage(page);
    const plain = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
    const still = await plain.newPage();
    await still.goto(page.url());
    for (const name of ["Status", "Term", "Course", "Result", `Result for ${course.nameEn}`]) {
      await expect(still.getByRole("combobox", { name, exact: true }), name).toHaveCount(1);
    }
    await plain.close();

    const form = page.getByTestId("status-form");
    await expect(async () => {
      await form.getByText("Status", { exact: true }).click();
      await expect(dropdown(form, "status")).toBeFocused({ timeout: 500 });
    }).toPass();
  });

  test("a click elsewhere closes the list", async ({ page }) => {
    await studentPage(page);
    const list = await openDropdown(dropdown(page.getByTestId("status-form"), "status"));
    await page.getByRole("heading", { level: 1 }).click({ force: true });
    await expect(list).toBeHidden();
  });

  test("in a popup: not cut off, Escape closes only the list, missing choice is explained", async ({ page }) => {
    await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
    await page.goto("/staff-accounts");
    await expectNoNativeDropdown(page);
    const popup = page.getByRole("dialog", { name: "New staff account" });
    await expect(async () => {
      await page.getByRole("button", { name: "New account" }).click();
      await expect(popup).toBeVisible({ timeout: 500 });
    }).toPass();
    const role = popup.getByRole("combobox", { name: "Role", exact: true });
    await expect(role).toHaveText("Choose…");
    await expect(role).toHaveAttribute("aria-required", "true");

    const list = await openDropdown(role);
    await expectListWhole(list);
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(popup).toBeVisible();

    const email = `e2e-role-${testTag().toLowerCase()}@test.local`;
    await popup.getByLabel("Name").fill("Role Tester");
    await popup.getByLabel("Email").fill(email);
    await popup.getByRole("button", { name: "Create account" }).click();
    const error = popup.getByTestId("field-error");
    await expect(error).toHaveText("Choose a role.");
    // Only our own field asks for it, so the browser adds no message of its own.
    await expect(popup.locator("input:invalid")).toHaveCount(1);
    await expect(popup.locator("input:invalid")).toHaveAttribute("name", "role");
    await expect(role).toBeFocused();
    await expect(role).toHaveAttribute("aria-invalid", "true");
    expect(await role.getAttribute("aria-describedby")).toBe(await error.getAttribute("id"));
    await expect(role).toHaveCSS("border-top-color", "rgb(180, 35, 24)");

    await pickOption(role, "TEACHER");
    await expect(error).toHaveCount(0);
    await popup.getByRole("button", { name: "Create account" }).click();
    await expect(popup.getByTestId("temporary-password")).toBeVisible();
    expect((await findStaffByEmail(email)).role).toBe("TEACHER");
  });

  test("in a form: sends its value, keeps it after saving, and a change hides the old message", async ({ page }) => {
    await studentPage(page);
    const form = page.getByTestId("status-form");
    const box = dropdown(form, "status");
    const saved = form.getByTestId("form-success");
    for (const value of ["GRADUATED", "DEFERRED"]) {
      await pickOption(box, value);
      await expect(saved).toHaveCount(0);
      await form.getByRole("button", { name: "Save status" }).first().click();
      await page.getByRole("dialog").getByRole("button", { name: "Save status" }).click();
      await expect(saved).toBeVisible();
      await expectPicked(box, value);
    }
    await page.reload();
    await expectPicked(box, "DEFERRED");
  });

  test("batch result goes back to Passed after saving, like the rest of the form", async ({ page }) => {
    const { course, term } = await studentPage(page);
    await page.goto(`/students?courseId=${course.id}&termId=${term.id}`);
    await expectNoNativeDropdown(page);
    const box = page.getByTestId("batch-result");
    await pickOption(box, "FAILED");
    await expect(async () => {
      await page.getByTestId("batch-student-checkbox").check();
      await expect(page.getByRole("button", { name: "Set result for 1 selected" })).toBeEnabled({ timeout: 500 });
    }).toPass();
    await page.getByRole("button", { name: "Set result for 1 selected" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Save results" }).click();
    await expect(page.getByTestId("form-success")).toBeVisible();
    await expect(page.getByTestId("student-row")).toContainText("Failed");
    await expectPicked(box, "PASSED");
  });

  test("a greyed-out dropdown doesn't open", async ({ page }) => {
    const staff = await createTestStaff("SUPER_ADMIN");
    await signInAndWait(page, staff);
    await page.goto(`/staff-accounts/${staff.id}`);
    const role = page.getByRole("combobox", { name: "Role", exact: true });
    await expect(role).toBeDisabled();
    await role.click({ force: true });
    await expect(page.getByTestId("dropdown-list")).toHaveCount(0);
  });
});
