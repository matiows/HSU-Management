import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  addPastRegistration,
  createExistingStudent,
  ensureSupportContacts,
  existingDb as db,
  findAndPick,
  useOwnNetwork,
} from "./existing-helpers";
import {
  createTestCourses,
  createTestStaff,
  createTestTerm,
  expectNoSidewaysScroll,
  openSidebar,
  pickOption,
  removeTestData,
  signInAndWait,
  testTag,
  testTermLabel,
} from "./helpers";

/** UI/UX pass ticket 01: sizes, borders, links, tab titles and focus (O1, O5, O8, O11, D3). */

const NAVY = "rgb(13, 29, 65)";
const GOLD = "rgb(255, 207, 1)";
const LANGS = ["am", "en"] as const;

/** An open term with the program's first course, so `/register/new` shows its form. */
async function openNewForm(tag: string) {
  const starter =
    (await db.course.findFirst({ where: { active: true }, orderBy: { sequence: "asc" } })) ??
    (await createTestCourses([{ tag: `${tag}S`, nameEn: `Starter ${tag}` }]))[0];
  return createTestTerm(testTermLabel(tag), [starter.id], { opensAt: new Date(Date.now() - 60_000) });
}

/** Every visible control and piece of text inside `scope`, with its size. */
async function measure(scope: Locator) {
  return scope.evaluate((root) => {
    const visible = (el: Element) => el.getClientRects().length > 0;
    const name = (el: Element) => el.getAttribute("data-testid") ?? el.textContent?.trim().slice(0, 40) ?? el.tagName;
    const fontPx = (el: Element) => parseFloat(getComputedStyle(el).fontSize);

    // A tick is as tall as its whole row (the label), not the little box.
    const controls = [...root.querySelectorAll("input:not([aria-hidden]), textarea, button")].filter(visible).map((el) => {
      const target = el instanceof HTMLInputElement && el.type === "checkbox" ? el.closest("label")! : el;
      return { name: name(el), height: target.getBoundingClientRect().height };
    });
    const fields = [
      ...root.querySelectorAll<HTMLElement>("input:not([type=checkbox]):not([aria-hidden]), textarea, [data-dropdown]"),
    ].filter(visible);
    const style = (el: Element) => getComputedStyle(el);
    const texts = [...root.querySelectorAll("p, span, li, dt, dd, label, button, a")]
      .filter(visible)
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()))
      .map((el) => ({ name: name(el), fontPx: fontPx(el) }));
    return {
      controls,
      fields: fields.map((el) => ({ name: name(el), fontPx: fontPx(el), border: style(el).borderTopColor })),
      labels: [...root.querySelectorAll("label > span:first-child, span:has(+ [data-dropdown])")]
        .filter(visible)
        .map((el) => ({ name: name(el), fontPx: fontPx(el) })),
      texts,
    };
  });
}

function contrastWithWhite(rgb: string) {
  const [r, g, b] = rgb.match(/[\d.]+/g)!.map((n) => {
    const c = Number(n) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

async function expectStudentSizes(scope: Locator, minHeight: number) {
  const { controls, fields, labels, texts } = await measure(scope);
  expect(controls.length).toBeGreaterThan(0);
  for (const c of controls) expect(c.height, `${c.name} height`).toBeGreaterThanOrEqual(minHeight);
  for (const f of fields) {
    expect(f.fontPx, `${f.name} text`).toBe(16);
    expect(contrastWithWhite(f.border), `${f.name} border ${f.border}`).toBeGreaterThanOrEqual(3);
  }
  for (const l of labels) {
    expect(l.fontPx, `label "${l.name}"`).toBeGreaterThanOrEqual(14);
    expect(l.fontPx, `label "${l.name}"`).toBeLessThanOrEqual(15);
  }
  for (const x of texts) expect(x.fontPx, `"${x.name}" text`).toBeGreaterThanOrEqual(13);
}

function outline(target: Locator) {
  return target.evaluate((el) => {
    const { outlineColor, outlineStyle, outlineWidth } = getComputedStyle(el);
    return { outlineColor, outlineStyle, outlineWidth };
  });
}

/** Presses Tab until `target` has the focus. */
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error("Tab never reached the element");
}

async function expectUnderlined(link: Locator) {
  await expect(link).toBeVisible();
  await expect(link).toHaveCSS("text-decoration-line", "underline");
}

test.describe("student look", () => {
  let tag: string;
  let minHeight: number;

  test.beforeEach(async ({ page, isMobile }) => {
    tag = testTag();
    minHeight = isMobile ? 44 : 40;
    await useOwnNetwork(page, tag);
    await ensureSupportContacts();
  });

  test.afterEach(async () => {
    await removeTestData(tag);
    await db.student.deleteMany({ where: { firstName: `Existing${tag}` } });
  });

  for (const lang of LANGS) {
    test(`New form: control sizes, text sizes and borders (${lang})`, async ({ page }) => {
      const term = await openNewForm(tag);
      await page.goto(`/register/new?lang=${lang}`);
      const form = page.getByTestId("new-form-wizard");
      await expect(page.getByTestId("field-first-name")).toBeVisible();
      await expectStudentSizes(form, minHeight);
      await expectNoSidewaysScroll(page);

      // The payment step too: dropdowns, file control and tick row.
      await page.getByTestId("field-first-name").fill("Look");
      await page.getByTestId("field-last-name").fill("Test");
      await page.getByTestId("field-phone").fill(`0955${`${Date.now()}`.slice(-6)}`);
      await page.getByTestId("field-email").fill(`look-${tag.toLowerCase()}@example.com`);
      await page.getByTestId("continue-basic").click();
      await expect(page.getByTestId("course-confirm")).toBeVisible();
      const picker = page.getByTestId("term-picker");
      if (await picker.isVisible()) await pickOption(picker, term.id);
      await expectStudentSizes(form, minHeight);
      await expectNoSidewaysScroll(page);
    });

    test(`Existing form: control sizes, text sizes and borders (${lang})`, async ({ page }) => {
      const [course, next] = await createTestCourses([
        { tag: `${tag}A`, nameEn: `Course A ${tag}` },
        { tag: `${tag}B`, nameEn: `Course B ${tag}` },
      ]);
      const student = await createExistingStudent(tag);
      await addPastRegistration(tag, student.id, course.id, "PASSED");
      await createTestTerm(testTermLabel(tag), [next.id], { opensAt: new Date(Date.now() - 60_000) });

      await page.goto(`/register/existing?lang=${lang}`);
      const form = page.getByTestId("existing-form-wizard");
      await expect(page.getByTestId("existing-search-input")).toBeVisible();
      await expectStudentSizes(form, minHeight);

      await findAndPick(page, `existing${tag}`);
      await expect(page.getByTestId("feedback-step")).toBeVisible();
      await expectStudentSizes(form, minHeight);
      await expectUnderlined(page.getByTestId("search-again"));
      await expectNoSidewaysScroll(page);

      await page.getByTestId("feedback-next").click();
      await expect(page.getByTestId("course-step")).toBeVisible();
      await expectStudentSizes(form, minHeight);
      await expectNoSidewaysScroll(page);
    });

    test(`links inside text are underlined (${lang})`, async ({ page }) => {
      await openNewForm(tag);
      const student = await createExistingStudent(tag);
      await db.student.update({ where: { id: student.id }, data: { phone: `0966${`${Date.now()}`.slice(-6)}` } });

      await page.goto(`/register/new?lang=${lang}`);
      await page.getByTestId("field-email").fill(student.email!);
      await page.getByTestId("field-email").blur();
      await expectUnderlined(page.getByTestId("existing-form-link"));
      await expectUnderlined(page.getByTestId("support-contacts").getByRole("link").first());

      await page.goto("/register/existing");
      await page.getByTestId("existing-search-input").fill(`nobody${tag} nowhere${tag}`);
      await page.getByTestId("existing-search-button").click();
      await expectUnderlined(page.getByTestId("new-form-link"));
      await expectUnderlined(page.getByTestId("support-contacts").getByRole("link").first());
    });

    test(`keyboard focus is navy on the form and gold in the navy bar (${lang})`, async ({ page }) => {
      await openNewForm(tag);
      await page.goto(`/register/new?lang=${lang}`);
      const languageSwitch = page.getByTestId("language-switch");
      await tabTo(page, languageSwitch);
      expect(await outline(languageSwitch)).toEqual({ outlineColor: GOLD, outlineStyle: "solid", outlineWidth: "2px" });

      for (const id of ["field-first-name", "continue-basic"]) {
        const target = page.getByTestId(id);
        await tabTo(page, target);
        expect(await outline(target), id).toEqual({ outlineColor: NAVY, outlineStyle: "solid", outlineWidth: "2px" });
      }
    });
  }
});

test("student tab titles name the page and the college in the page's language", async ({ page }) => {
  const titles = [
    { path: "/register/new", am: "የአዲስ ተማሪ ምዝገባ", en: "New student registration" },
    { path: "/register/existing", am: "የነባር ተማሪ ምዝገባ", en: "Existing student registration" },
    { path: "/scholarship", am: "የነፃ ትምህርት ዕድል ማመልከቻ", en: "Scholarship application" },
    { path: "/late-submission", am: "ዘግይቶ የሚቀርብ ሥራ", en: "Late submission" },
    { path: "/register/new/thanks/none", am: "እናመሰግናለን", en: "Thank you" },
    { path: "/register/existing/thanks/none", am: "እናመሰግናለን", en: "Thank you" },
  ];
  for (const { path, am, en } of titles) {
    await page.goto(`${path}?lang=am`);
    await expect(page).toHaveTitle(`${am} · ቅዱስ ፊልጶስ ኮሌጅ`);
    await page.goto(`${path}?lang=en`);
    await expect(page).toHaveTitle(`${en} · St. Philip College`);
  }
});

test("staff keyboard focus is navy on light and gold in the navy bar", async ({ page }) => {
  await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
  const navy = { outlineColor: NAVY, outlineStyle: "solid", outlineWidth: "2px" };

  const account = page.getByRole("button", { name: /^Account menu/ });
  await tabTo(page, account);
  expect(await outline(account)).toEqual({ ...navy, outlineColor: GOLD });

  // The account popup hangs from the navy bar but is white.
  await page.keyboard.press("Enter");
  const signOut = page.getByRole("menuitem", { name: "Sign out" });
  await page.keyboard.press("ArrowDown");
  await expect(signOut).toBeFocused();
  expect(await outline(signOut)).toEqual(navy);
  await page.keyboard.press("Escape");

  // On phones the same link sits in the light slide-in menu.
  const link = (await openSidebar(page)).getByRole("link", { name: "Staff accounts" });
  await tabTo(page, link);
  expect(await outline(link)).toEqual(navy);
});
