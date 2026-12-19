# 01: Student look and focus
Status: done (ed41724)
Blocked by: none
Type: AFK
Findings: O1, O5, O8, O11, D3

## What it delivers
Student pages get their own sizes (the staff 13px scale stays on staff
pages): bigger controls and text, visible field borders, real-looking links,
a page-specific tab title, and a visible keyboard focus on both sites.

## Acceptance
- [x] O1, 360px, Amharic and English, `/register/new` and `/register/existing`:
      every input, select, textarea, button and tick row is ≥ 44px tall;
      input / select / textarea text is 16px; labels and body text 14–15px
      (hints may stay smaller but ≥ 13px). Browser test (phone project)
      measuring bounding boxes and computed font sizes on step 1 of each form.
- [x] O1, 1280px: student controls ≥ 40px tall, same font sizes. Browser test
      (desktop project).
- [x] O1: staff pages unchanged (13px scale): existing `staff-layout.spec.ts`
      and `staff-pages.spec.ts` still pass.
- [x] O8: student field borders have ≥ 3:1 contrast against white (rule test
      on the colour value, or a browser test reading the computed border).
- [x] O5: on student pages, links inside text ("Go to the Existing / New
      student form", "Not you? Search again", contact links) are underlined
      without hover. Browser test checks `text-decoration-line: underline`,
      both languages.
- [x] O11: tab title is "{page title} · {college name}" in the page's
      language, e.g. "የአዲስ ተማሪ ምዝገባ · ቅዱስ ፊልጶስ ኮሌጅ" and "New student
      registration · St. Philip College". Browser test on `/register/new` and
      `/register/existing` in both languages; titles come from existing copy
      in `src/i18n/am.ts` / `en.ts`.
- [x] D3: keyboard focus outline is navy `#0D1D41` on light backgrounds (student
      and staff pages) and gold only inside the navy bars. Browser test: Tab to
      the primary button on `/register/new` (both languages) and to a sidebar
      link on staff Home; computed outline colour is navy; on the student
      language switch (navy bar) it is gold.
- [x] Existing tests still pass: `new-form*.spec.ts`, `existing-form-*.spec.ts`,
      `student-pages.spec.ts`, `staff-*.spec.ts` (desktop + phone).

## Notes
- Shared classes: `src/components/styles.ts` (`buttonClass`, `inputClassFor`,
  `checkboxClass`), `src/components/form-parts.tsx` (`Field`). Add student
  variants (e.g. a `student` size) rather than changing the staff defaults.
- Focus: `src/app/globals.css` (`:focus-visible` is gold today) and the
  `focus:ring-gold/60` in `styles.ts`.
- Tab titles: `generateMetadata` in each student page, or the student layout.
- Before building, check `docs/decisions.md` for a newer student-form layout
  decision (D20, owner's separate chat); skip anything it already covers.
