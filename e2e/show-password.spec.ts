import { expect, test, type Locator, type Page } from "@playwright/test";
import { createTestStaff, expectNoSidewaysScroll, signIn, signInAndWait } from "./helpers";

const LONG = `Long2026${"W".repeat(80)}`;

function passwordField(page: Page, label: string) {
  const input = page.getByLabel(label, { exact: true });
  const box = page.getByTestId("password-box").filter({ has: input });
  return { input, box, show: box.getByRole("button", { name: "Show password" }), hide: box.getByRole("button", { name: "Hide password" }) };
}

/** Clicks the eye until it answers: the page's scripts may still be loading. */
async function reveal({ input, show }: { input: Locator; show: Locator }) {
  await expect(async () => {
    if (await show.isVisible()) await show.click();
    await expect(input).toHaveAttribute("type", "text", { timeout: 500 });
  }).toPass();
}

/** Every password field on the page: hidden first, its own eye, room for the icon, easy to tap. */
async function checkFields(page: Page, fields: { label: string; autocomplete: string }[], isMobile: boolean) {
  const url = page.url();
  await expect(page.locator('input[type="password"]')).toHaveCount(fields.length);
  await expect(page.getByRole("button", { name: "Show password" })).toHaveCount(fields.length);

  for (const { label, autocomplete } of fields) {
    const field = passwordField(page, label);
    await expect(field.input).toHaveAttribute("type", "password");
    await expect(field.input).toHaveAttribute("autocomplete", autocomplete);
    await field.input.fill(LONG);

    await reveal(field);
    await expect(field.hide).toBeVisible();
    // Only this field is shown, and nothing was sent.
    await expect(page.locator('input[type="password"]')).toHaveCount(fields.length - 1);
    await expect(page.getByTestId("form-error")).toHaveCount(0);
    expect(page.url()).toBe(url);

    // The text stops before the icon.
    const input = (await field.input.boundingBox())!;
    const button = (await field.hide.boundingBox())!;
    const padding = await field.input.evaluate((el) => parseFloat(getComputedStyle(el).paddingRight));
    expect(button.x).toBeGreaterThanOrEqual(input.x + input.width - padding);
    expect(button.x + button.width).toBeLessThanOrEqual(input.x + input.width);

    if (isMobile) {
      // 44px both ways, including the invisible edge above and below the icon.
      expect(button.width).toBeGreaterThanOrEqual(44);
      const middle = button.y + button.height / 2;
      for (const y of [middle - 21, middle + 21]) {
        const name = await page.evaluate(
          ([x, top]) => document.elementFromPoint(x, top)?.closest("button")?.getAttribute("aria-label"),
          [button.x + button.width / 2, y],
        );
        expect(name).toBe("Hide password");
      }
    }

    await field.hide.click();
    await expect(field.input).toHaveAttribute("type", "password");
    await expect(field.input).toHaveValue(LONG);
  }
  await expectNoSidewaysScroll(page);
}

/** Holds the form's request, so the page can be checked while it is being sent. */
async function holdSending(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/*", async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  return release;
}

test("sign in: the password can be shown and hidden", async ({ page, isMobile }) => {
  await page.goto("/");
  await checkFields(page, [{ label: "Password", autocomplete: "current-password" }], isMobile);
});

test("first password: both fields can be shown and hidden", async ({ page, isMobile }) => {
  const staff = await createTestStaff("ASSISTANT", { temporary: true });
  await signIn(page, staff.email, staff.password);
  await expect(page).toHaveURL("/set-password");
  await checkFields(
    page,
    [
      { label: "New password", autocomplete: "new-password" },
      { label: "New password again", autocomplete: "new-password" },
    ],
    isMobile,
  );
});

test("change password: all three fields can be shown, and all are hidden once sent", async ({ page, isMobile }) => {
  await signInAndWait(page, await createTestStaff("TEACHER"));
  await page.goto("/account/password");
  await checkFields(
    page,
    [
      { label: "Current password", autocomplete: "current-password" },
      { label: "New password", autocomplete: "new-password" },
      { label: "New password again", autocomplete: "new-password" },
    ],
    isMobile,
  );

  for (const label of ["Current password", "New password", "New password again"]) {
    const field = passwordField(page, label);
    await field.input.fill("not-my-password-1");
    await reveal(field);
  }
  const release = await holdSending(page);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("button", { name: "Saving…" })).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(3);
  release();
  await expect(page.getByTestId("form-error")).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(3);
});

test("a shown password is hidden as the form is sent, and still signs in", async ({ page }) => {
  const staff = await createTestStaff("TEACHER");
  await page.goto("/");
  await page.getByLabel("Email").fill(staff.email);
  const field = passwordField(page, "Password");
  await field.input.fill(staff.password);
  await reveal(field);
  const release = await holdSending(page);
  await field.input.press("Enter");
  await expect(page.getByRole("button", { name: "Signing in…" })).toBeVisible();
  await expect(field.input).toHaveAttribute("type", "password");
  release();
  await expect(page).toHaveURL("/home");
});

test("the eye works from the keyboard, and typing goes on where it was after a click", async ({ page }) => {
  await page.goto("/");
  const field = passwordField(page, "Password");
  await field.input.fill("abc");
  await reveal(field);
  await field.hide.click();
  await field.input.press("End");
  await field.show.click();
  await expect(field.input).toBeFocused();
  await page.keyboard.type("def");
  await expect(field.input).toHaveValue("abcdef");

  await page.keyboard.press("Tab");
  await expect(field.hide).toBeFocused();
  await page.keyboard.press("Space");
  await expect(field.input).toHaveAttribute("type", "password");
  await expect(field.show).toBeFocused();
  await expect(page.getByTestId("form-error")).toHaveCount(0);
});
