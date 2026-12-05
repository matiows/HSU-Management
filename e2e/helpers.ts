import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { PrismaClient, type StaffRole } from "@prisma/client";
import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { assertLocalDatabase } from "../src/lib/local-only";

if (!process.env.DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");
assertLocalDatabase(process.env);

const db = new PrismaClient();
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export type TestStaff = { id: string; name: string; email: string; role: StaffRole; password: string };

/** A fresh staff account with its own sign-in, unique per test so tests can run in parallel. */
export async function createTestStaff(
  role: StaffRole,
  options: { temporary?: boolean; name?: string } = {},
): Promise<TestStaff> {
  const tag = randomUUID().slice(0, 8);
  const email = `e2e-${role.toLowerCase()}-${tag}@test.local`;
  const password = `Start${tag}9`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const staff = await db.staffUser.create({
    data: {
      name: options.name ?? `Tester ${role.toLowerCase()} ${tag}`,
      email,
      role,
      authUserId: data.user.id,
      mustChangePassword: options.temporary ?? false,
    },
  });
  return { id: staff.id, name: staff.name, email, role, password };
}

export async function findStaffByEmail(email: string) {
  return db.staffUser.findUniqueOrThrow({ where: { email } });
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function signInAndWait(page: Page, staff: TestStaff, path = "/home") {
  await signIn(page, staff.email, staff.password);
  await expect(page).toHaveURL(path);
}

/** Opens the account menu at the top right and returns it. */
export async function openAccountMenu(page: Page) {
  await page.getByRole("button", { name: /^Account menu/ }).click();
  const menu = page.getByRole("menu", { name: "Account" });
  await expect(menu).toBeVisible();
  return menu;
}

export async function signOut(page: Page) {
  const menu = await openAccountMenu(page);
  await menu.getByRole("menuitem", { name: "Sign out" }).click();
}

/** The sidebar links; on phones they sit behind the menu button. */
export async function openSidebar(page: Page) {
  const menuButton = page.getByRole("button", { name: "Open menu" });
  if (await menuButton.isVisible()) await menuButton.click();
  const nav = page.getByRole("navigation", { name: "Sections" }).filter({ visible: true });
  await expect(nav).toBeVisible();
  return nav;
}
