import type { StaffRole } from "@prisma/client";
import { expect, test, type Browser } from "@playwright/test";
import {
  createTestStaff,
  dropdown,
  expectNoSidewaysScroll,
  findStaffByEmail,
  openAccountMenu,
  openSidebar,
  pickOption,
  signIn,
  signInAndWait,
  signOut,
  type TestStaff,
} from "./helpers";

const INCORRECT = "Email or password is incorrect.";
const DEACTIVATED = "This account has been deactivated. Contact a Super Admin.";

async function newPage(browser: Browser) {
  const context = await browser.newContext();
  return context.newPage();
}

test.describe("signing in and out", () => {
  test("on a phone the navy panel is compact and the form is near the top", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout only");
    await page.goto("/");
    const panel = (await page.getByTestId("sign-in-panel").boundingBox())!;
    expect(panel.y).toBe(0);
    expect(panel.width).toBe(360);
    expect(panel.height).toBeLessThanOrEqual(140);
    const heading = (await page.getByRole("heading", { level: 1, name: "Staff sign in" }).boundingBox())!;
    expect(heading.y).toBeGreaterThanOrEqual(panel.height);
    expect(heading.y).toBeLessThanOrEqual(300);
    await expectNoSidewaysScroll(page);
  });

  test("a wrong password and an unknown email show the same message", async ({ page }) => {
    const teacher = await createTestStaff("TEACHER");

    await signIn(page, teacher.email, "wrong-password-1");
    await expect(page.getByTestId("form-error")).toHaveText(INCORRECT);
    await expect(page.getByLabel("Email")).toHaveValue(teacher.email);

    await signIn(page, `nobody-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`, "wrong-password-1");
    await expect(page.getByTestId("form-error")).toHaveText(INCORRECT);
  });

  test("the right email and password open the staff home; Sign out ends the session", async ({ page }) => {
    const admin = await createTestStaff("ADMIN");
    await signIn(page, admin.email.toUpperCase(), admin.password);
    await expect(page).toHaveURL("/home");
    const menu = await openAccountMenu(page);
    await expect(menu.getByTestId("signed-in-as")).toContainText(admin.name);
    await expect(menu.getByTestId("signed-in-as")).toContainText(admin.email);
    await expect(menu.getByTestId("signed-in-as")).toContainText("Admin");

    await menu.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL("/?reason=signed-out");
    await expect(page.getByTestId("form-success")).toHaveText("You've signed out.");

    await page.goto("/home");
    await expect(page).toHaveURL("/?next=%2Fhome");
  });

  test("a signed-out visit to a staff page returns there after sign-in", async ({ page }) => {
    const owner = await createTestStaff("SUPER_ADMIN");
    await page.goto("/staff-accounts");
    await expect(page).toHaveURL("/?next=%2Fstaff-accounts");
    await page.getByLabel("Email").fill(owner.email);
    await page.getByLabel("Password", { exact: true }).fill(owner.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/staff-accounts");
  });

  test("a signed-in visit to the sign-in page goes to the staff home", async ({ page }) => {
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await page.goto("/");
    await expect(page).toHaveURL("/home");
  });

  test("the session cookie is server-only and lasts 7 days", async ({ page, context }) => {
    await signInAndWait(page, await createTestStaff("TEACHER"));
    const authCookies = (await context.cookies()).filter((cookie) => cookie.name.startsWith("sb-"));
    expect(authCookies.length).toBeGreaterThan(0);
    const sevenDays = Date.now() / 1000 + 7 * 24 * 60 * 60;
    for (const cookie of authCookies) {
      expect(cookie.httpOnly).toBe(true);
      expect(Math.abs(cookie.expires - sevenDays)).toBeLessThan(120);
    }
  });
});

test.describe("wrong-password limit", () => {
  const LOCKED = "Too many wrong passwords for this email. Try again in 15 minutes.";

  test("5 wrong passwords lock that email for 15 minutes, even with the right password", async ({ page }) => {
    const staff = await createTestStaff("TEACHER");
    for (let i = 1; i <= 5; i++) {
      await signIn(page, staff.email, `wrong-guess-${i}`);
      await expect(page.getByTestId("form-error")).toHaveText(INCORRECT);
    }
    await signIn(page, staff.email, staff.password);
    await expect(page.getByTestId("form-error")).toHaveText(LOCKED);

    const other = await createTestStaff("TEACHER");
    await signInAndWait(page, other);
  });

  test("an email without an account gets the same lock message", async ({ page }) => {
    const email = `nobody-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;
    for (let i = 1; i <= 5; i++) {
      await signIn(page, email, `wrong-guess-${i}`);
      await expect(page.getByTestId("form-error")).toHaveText(INCORRECT);
    }
    await signIn(page, email, "wrong-guess-6");
    await expect(page.getByTestId("form-error")).toHaveText(LOCKED);
  });

  test("wrong current passwords on Change password count too", async ({ page }) => {
    const staff = await createTestStaff("ASSISTANT");
    await signInAndWait(page, staff);
    const tryCurrent = async (current: string) => {
      await page.goto("/account/password");
      await page.getByLabel("Current password").fill(current);
      await page.getByLabel("New password", { exact: true }).fill("BrandNew2026");
      await page.getByLabel("New password again").fill("BrandNew2026");
      await page.getByRole("button", { name: "Change password" }).click();
    };
    for (let i = 1; i <= 5; i++) {
      await tryCurrent(`wrong-guess-${i}`);
      await expect(page.getByTestId("form-error")).toHaveText("Your current password is incorrect.");
    }
    await tryCurrent(staff.password);
    await expect(page.getByTestId("form-error")).toHaveText(LOCKED);
  });
});

test.describe("temporary passwords", () => {
  test("first sign-in forces a new password before anything else", async ({ page }) => {
    const staff = await createTestStaff("ASSISTANT", { temporary: true });
    await signIn(page, staff.email, staff.password);
    await expect(page).toHaveURL("/set-password");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Choose a new password");

    await page.goto("/home");
    await expect(page).toHaveURL("/set-password");

    const newPassword = page.getByLabel("New password", { exact: true });
    const again = page.getByLabel("New password again");
    const save = page.getByRole("button", { name: "Save and continue" });

    await newPassword.fill("short1");
    await again.fill("short1");
    await save.click();
    await expect(page.getByTestId("form-error")).toHaveText("Use at least 8 characters.");

    await newPassword.fill("onlyletters");
    await again.fill("onlyletters");
    await save.click();
    await expect(page.getByTestId("form-error")).toHaveText("Include at least one number.");

    await newPassword.fill("Different123");
    await again.fill("Different124");
    await save.click();
    await expect(page.getByTestId("form-error")).toHaveText("The two new passwords don't match.");

    await newPassword.fill(staff.password);
    await again.fill(staff.password);
    await save.click();
    await expect(page.getByTestId("form-error")).toHaveText("Choose a password different from the temporary one.");

    await newPassword.fill("MyOwnPass2026");
    await again.fill("MyOwnPass2026");
    await save.click();
    await expect(page).toHaveURL("/home");
    expect((await findStaffByEmail(staff.email)).mustChangePassword).toBe(false);

    await signOut(page);
    await signIn(page, staff.email, "MyOwnPass2026");
    await expect(page).toHaveURL("/home");
  });

  test("staff can change their own password", async ({ page }) => {
    const staff = await createTestStaff("TEACHER");
    await signInAndWait(page, staff);
    const menu = await openAccountMenu(page);
    await menu.getByRole("menuitem", { name: "Change password" }).click();
    await expect(page).toHaveURL("/account/password");

    await page.getByLabel("Current password").fill("not-my-password-1");
    await page.getByLabel("New password", { exact: true }).fill("BrandNew2026");
    await page.getByLabel("New password again").fill("BrandNew2026");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByTestId("form-error")).toHaveText("Your current password is incorrect.");

    await page.getByLabel("Current password").fill(staff.password);
    await page.getByLabel("New password", { exact: true }).fill("BrandNew2026");
    await page.getByLabel("New password again").fill("BrandNew2026");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByTestId("form-success")).toHaveText("Your password has been changed.");

    await signOut(page);
    await signIn(page, staff.email, staff.password);
    await expect(page.getByTestId("form-error")).toHaveText(INCORRECT);
    await signIn(page, staff.email, "BrandNew2026");
    await expect(page).toHaveURL("/home");
  });
});

test.describe("staff home and role access", () => {
  const EXPECTED: Record<StaffRole, string[]> = {
    TEACHER: ["studentDirectory", "hsuEnrollment"],
    ASSISTANT: ["studentDirectory", "hsuEnrollment", "paymentReview"],
    ADMIN: ["studentDirectory", "hsuEnrollment", "termsCourses", "paymentReview", "scholarshipReview", "csvImport"],
    SUPER_ADMIN: [
      "studentDirectory",
      "hsuEnrollment",
      "termsCourses",
      "paymentReview",
      "scholarshipReview",
      "csvImport",
      "staffAccounts",
    ],
  };

  for (const [role, sections] of Object.entries(EXPECTED) as [StaffRole, string[]][]) {
    test(`${role} sees only their sections`, async ({ page }) => {
      await signInAndWait(page, await createTestStaff(role));
      const shown = await page.locator('[data-testid^="section-"]').evaluateAll((items) =>
        items.map((item) => item.getAttribute("data-testid")!.replace("section-", "")),
      );
      expect(shown).toEqual(sections);
      for (const section of sections) {
        const built = section !== "scholarshipReview" && section !== "csvImport";
        if (built) await expect(page.getByTestId(`section-${section}`).getByRole("link")).toContainText("Open");
        else await expect(page.getByTestId(`section-${section}`)).toContainText("Coming soon");
      }
    });
  }

  for (const role of ["TEACHER", "ASSISTANT", "ADMIN"] as const) {
    test(`${role} opening Staff accounts directly sees "no access"`, async ({ page }) => {
      const staff = await createTestStaff(role);
      await signInAndWait(page, staff);
      await page.goto("/staff-accounts");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("You don't have access to this page.");
      await page.goto(`/staff-accounts/${staff.id}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("You don't have access to this page.");
    });
  }
});

test.describe("staff accounts (Super Admin)", () => {
  let owner: TestStaff;

  test.beforeEach(async ({ page }) => {
    owner = await createTestStaff("SUPER_ADMIN");
    await signInAndWait(page, owner);
    await page.getByTestId("section-staffAccounts").getByRole("link").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Staff accounts");
  });

  test("creating an account shows the temporary password once, and it works", async ({ page, browser, context }) => {
    const email = `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;
    await page.getByRole("button", { name: "New account" }).click();
    await expect(page.getByRole("dialog", { name: "New staff account" })).toBeVisible();
    await page.getByLabel("Name").fill("Selam Tesfaye");
    await page.getByLabel("Email").fill(email);
    await pickOption(dropdown(page, "role"), "TEACHER");
    await page.getByRole("button", { name: "Create account" }).click();

    const temporary = page.getByTestId("temporary-password");
    await expect(temporary).toBeVisible();
    const password = (await temporary.textContent())!;
    expect(password).toMatch(/^[A-Za-z0-9]{14}$/);

    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: "Copy" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();

    const row = page.getByTestId("staff-row").filter({ hasText: email });
    await expect(row).toContainText("Teacher");
    await expect(row).toContainText("Temporary password");

    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.getByRole("button", { name: "New account" }).click();
    await expect(page.getByLabel("Name")).toHaveValue("");
    await expect(page.getByTestId("temporary-password")).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId("temporary-password")).toHaveCount(0);

    const newcomer = await newPage(browser);
    await signIn(newcomer, email, password);
    await expect(newcomer).toHaveURL("/set-password");
  });

  test("a duplicate email is refused", async ({ page }) => {
    await page.getByRole("button", { name: "New account" }).click();
    await page.getByLabel("Name").fill("Copy Cat");
    await page.getByLabel("Email").fill(owner.email);
    await pickOption(dropdown(page, "role"), "ADMIN");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByTestId("form-error")).toHaveText("A staff account with this email already exists.");
  });

  test("editing name, email and role", async ({ page, browser }) => {
    const person = await createTestStaff("TEACHER");
    await page.goto(`/staff-accounts/${person.id}`);
    const newEmail = person.email.replace("e2e-", "moved-");

    await page.getByLabel("Name").fill("Renamed Person");
    await page.getByLabel("Email").fill(newEmail);
    await pickOption(dropdown(page, "role"), "ASSISTANT");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByTestId("form-success")).toHaveText("Changes saved.");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Renamed Person");

    const other = await newPage(browser);
    await signIn(other, newEmail, person.password);
    await expect(other).toHaveURL("/home");
    await expect((await openAccountMenu(other)).getByTestId("signed-in-as")).toContainText("Assistant");
  });

  test("deactivating signs the person out on their next click; reactivating lets them back in", async ({
    page,
    browser,
  }) => {
    const person = await createTestStaff("ASSISTANT");
    const theirs = await newPage(browser);
    await signInAndWait(theirs, person);

    await page.goto(`/staff-accounts/${person.id}`);
    await page.getByRole("button", { name: "Deactivate account" }).click();
    const dialog = page.getByRole("dialog", { name: `Deactivate ${person.name}?` });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Deactivate" }).click();
    await expect(page.getByTestId("form-success")).toHaveText("Account deactivated.");
    await expect(page.getByRole("button", { name: "Reactivate account" })).toBeVisible();

    await (await openSidebar(theirs)).getByRole("link", { name: "Home" }).click();
    await expect(theirs).toHaveURL("/?reason=deactivated");
    await expect(theirs.getByTestId("form-error")).toHaveText(DEACTIVATED);

    await signIn(theirs, person.email, person.password);
    await expect(theirs.getByTestId("form-error")).toHaveText(DEACTIVATED);

    await page.getByRole("button", { name: "Reactivate account" }).click();
    await expect(page.getByTestId("form-success")).toHaveText("Account reactivated.");
    await signIn(theirs, person.email, person.password);
    await expect(theirs).toHaveURL("/home");
  });

  test("resetting a password gives a new temporary one; the old one stops working", async ({ page, browser }) => {
    const person = await createTestStaff("TEACHER");
    await page.goto(`/staff-accounts/${person.id}`);
    await page.getByRole("button", { name: "Reset password" }).click();
    await page.getByRole("dialog", { name: `Reset ${person.name}'s password?` }).getByRole("button", { name: "Reset" }).click();
    const temporary = page.getByTestId("temporary-password");
    await expect(temporary).toBeVisible();
    const password = (await temporary.textContent())!;

    const theirs = await newPage(browser);
    await signIn(theirs, person.email, person.password);
    await expect(theirs.getByTestId("form-error")).toHaveText(INCORRECT);
    await signIn(theirs, person.email, password);
    await expect(theirs).toHaveURL("/set-password");
  });

  test("Cancel in the confirmation popup changes nothing", async ({ page, browser }) => {
    const person = await createTestStaff("TEACHER");
    await page.goto(`/staff-accounts/${person.id}`);

    await page.getByRole("button", { name: "Deactivate account" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    await page.getByRole("button", { name: "Reset password" }).click();
    await page.getByRole("dialog", { name: /Reset/ }).getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByTestId("temporary-password")).toHaveCount(0);

    const theirs = await newPage(browser);
    await signInAndWait(theirs, person);
    expect((await findStaffByEmail(person.email)).active).toBe(true);
  });

  test("a Super Admin can't change their own role or deactivate themselves", async ({ page }) => {
    await page.goto(`/staff-accounts/${owner.id}`);
    await expect(page.getByLabel("Role")).toBeDisabled();
    await expect(page.getByText("You can't change your own role. Ask another Super Admin.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Deactivate account" })).toHaveCount(0);
    await expect(page.getByText("You can't deactivate yourself. Ask another Super Admin.")).toBeVisible();
  });
});
