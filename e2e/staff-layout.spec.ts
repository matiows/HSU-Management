import type { StaffRole } from "@prisma/client";
import { expect, test } from "@playwright/test";
import {
  createTestStaff,
  createTestTerm,
  expectNoSidewaysScroll,
  expectTapArea,
  LONG_PAGE,
  openAccountMenu,
  openSidebar,
  removeTestData,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";

const NAV: Record<StaffRole, string[]> = {
  TEACHER: ["home", "studentDirectory", "hsuEnrollment"],
  ASSISTANT: ["home", "studentDirectory", "hsuEnrollment", "paymentReview"],
  ADMIN: ["home", "studentDirectory", "hsuEnrollment", "termsCourses", "paymentReview", "scholarshipReview"],
  SUPER_ADMIN: ["home", "studentDirectory", "hsuEnrollment", "termsCourses", "paymentReview", "scholarshipReview", "staffAccounts"],
};

test.describe("sidebar", () => {
  for (const [role, keys] of Object.entries(NAV) as [StaffRole, string[]][]) {
    test(`${role} sees Home and only their sections, and each opens its page`, async ({ page }) => {
      await signInAndWait(page, await createTestStaff(role));
      let nav = await openSidebar(page);
      const shown = await nav.locator('[data-testid^="nav-"]').evaluateAll((items) =>
        items.map((item) => item.getAttribute("data-testid")!.replace("nav-", "")),
      );
      expect(shown).toEqual(keys);
      await expect(nav).not.toContainText(/Soon|CSV import/);
      for (const key of keys.slice(1)) {
        const link = nav.getByTestId(`nav-${key}`).getByRole("link");
        const title = (await link.getByTestId("menu-name").textContent())!; // without the number of what waits
        await link.click();
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(title, LONG_PAGE);
        nav = await openSidebar(page);
      }
    });
  }

  test("marks the page you're on and moves between pages", async ({ page }) => {
    await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
    let nav = await openSidebar(page);
    await expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");

    await nav.getByRole("link", { name: "Staff accounts" }).click();
    await expect(page).toHaveURL("/staff-accounts", LONG_PAGE);
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeHidden();
    nav = await openSidebar(page);
    await expect(nav.getByRole("link", { name: "Staff accounts" })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current", "page");
  });
});

test.describe("account menu", () => {
  test("shows who is signed in, with Change password and Sign out", async ({ page }) => {
    const staff = await createTestStaff("ASSISTANT");
    await signInAndWait(page, staff);
    const menu = await openAccountMenu(page);
    await expect(menu.getByTestId("signed-in-as")).toContainText(staff.name);
    await expect(menu.getByTestId("signed-in-as")).toContainText(staff.email);
    await expect(menu.getByTestId("signed-in-as")).toContainText("Assistant");
    await expect(menu.getByRole("menuitem")).toHaveText(["Change password", "Sign out"]);
  });

  test("closes with Escape or a click outside, and works from the keyboard", async ({ page }) => {
    await signInAndWait(page, await createTestStaff("TEACHER"));
    const menu = await openAccountMenu(page);
    await expect(menu.getByRole("menuitem", { name: "Change password" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: "Change password" })).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(page.getByRole("button", { name: /^Account menu/ })).toBeFocused();

    await openAccountMenu(page);
    await page.mouse.click(4, 400);
    await expect(page.getByRole("menu")).toBeHidden();
  });
});

test.describe("top bar", () => {
  test("is the navy bar with the college name and seal, which leads home", async ({ page }) => {
    await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
    await page.goto("/staff-accounts");
    const bar = page.getByRole("banner");
    const homeLink = bar.getByRole("link", { name: "St. Philip College staff home" });
    await expect(homeLink.getByTestId("wordmark")).toContainText("St. Philip College");
    await expect(homeLink.getByTestId("wordmark")).toContainText("Holy Sophia University");
    await expect(homeLink.locator('img[src*="hsu-seal"]')).toBeVisible();
    await expect(bar.getByRole("button", { name: /^Account menu/ })).toBeVisible();

    await homeLink.click();
    await expect(page).toHaveURL("/home");
  });

  test("an account's page has a breadcrumb back to Staff accounts", async ({ page }) => {
    const owner = await createTestStaff("SUPER_ADMIN");
    await signInAndWait(page, owner);
    const trail = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(trail).toHaveCount(0);

    await page.goto(`/staff-accounts/${owner.id}`);
    await expect(trail).toContainText("Staff accounts");
    await expect(trail).toContainText("Account details");
    await trail.getByRole("link", { name: "Staff accounts" }).click();
    await expect(page).toHaveURL("/staff-accounts", LONG_PAGE);
  });
});

test.describe("phones", () => {
  test("the sidebar opens from the menu button and closes after choosing a page", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout only");
    await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
    await expect(page.getByRole("navigation", { name: "Sections" }).filter({ visible: true })).toHaveCount(0);
    const nav = await openSidebar(page);
    await nav.getByRole("link", { name: "Staff accounts" }).click();
    await expect(page).toHaveURL("/staff-accounts", LONG_PAGE);
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeHidden();
  });

  test("the breadcrumbs are easy to tap", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout only");
    const tag = testTag();
    try {
      const owner = await createTestStaff("SUPER_ADMIN");
      const term = await createTestTerm(testTermLabel(tag), []);
      await signInAndWait(page, owner);
      for (const path of [`/staff-accounts/${owner.id}`, "/terms-courses/terms/new", `/terms-courses/terms/${term.id}`]) {
        await page.goto(path);
        await expectTapArea(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link"));
        await expectNoSidewaysScroll(page);
      }
    } finally {
      await removeTestData(tag);
    }
  });

  test("staff pages fit a small phone without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const owner = await createTestStaff("SUPER_ADMIN");
    await signInAndWait(page, owner);
    for (const path of ["/home", "/staff-accounts", `/staff-accounts/${owner.id}`, "/account/password"]) {
      await page.goto(path);
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(scrollWidth, path).toBeLessThanOrEqual(innerWidth);
    }
  });
});
