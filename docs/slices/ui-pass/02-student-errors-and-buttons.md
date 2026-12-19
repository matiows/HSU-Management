# 02: Student errors and buttons
Status: done (4c8e771)
Blocked by: 01
Type: AFK
Findings: O2, O3, O4, O6, O7

## What it delivers
Errors on the New and Existing forms show next to the field they are about,
in the page's language; buttons explain themselves instead of greying out;
the duplicate notice is where the student is looking; each step opens at the
top.

## Acceptance
- [x] O2, both languages, 360px + 1280px: on New step 1, Continue with every
      field empty marks each missing required field (red border,
      `aria-invalid="true"`) with its own message under it (existing copy:
      first name, middle-or-last, phone, email) and moves focus to the first
      one. Same for the scholarship questions (each unanswered question gets
      its own message). Browser test `new-form.spec.ts` /
      `new-form-scholarship.spec.ts`.
- [x] O2: each field error is linked with `aria-describedby`. Browser test.
- [x] O3, both languages: New step 2 with no receipt and no scholarship tick:
      Submit is enabled; clicking it shows "Upload a screenshot of a receipt,
      or tick “consider me for a scholarship”." under the receipt field.
      Existing course step with several cards and none chosen: Submit shows
      "Choose a course."; with a card but no receipt and no tick: "Upload a
      screenshot of a receipt." Existing edit after unticking the scholarship
      tick with no receipt: Save shows the untick line. Buttons are disabled
      only while sending or uploading. Browser tests in
      `new-form-payment.spec.ts`, `existing-form-wizard.spec.ts`,
      `existing-form-thanks.spec.ts`.
- [x] O4, Amharic: New thank-you edit with an empty first name shows
      "ስምዎን ያስገቡ።" (not English); every error code the New submit, edit and
      cancel actions return (validation, duplicate, expired, missing,
      unavailable, ineligible term) maps to existing am/en copy, falling back
      to `errors.generic`. Rule test listing each code → message key; browser
      test for the empty first name in Amharic.
- [x] O6, 360px, both languages: entering an existing student's email on New
      step 1 shows the duplicate notice directly above Continue (visible in
      the viewport without scrolling up). Browser test.
- [x] O7, 360px: moving to the next step (both forms, forward and Back)
      scrolls to the top of the page. Browser test checks `scrollY` is 0.
- [x] Existing tests still pass, updated where they expected the old
      disabled buttons or bottom-of-step error.

## Notes
- Wizards: `register/new/new-form-wizard.tsx`, `register/existing/existing-steps.tsx`;
  thank-you panels: `register/new/thanks/thanks-panel.tsx` (raw `result.error`
  at the edit and cancel calls), `existing/thanks/existing-thanks-panel.tsx`
  (`editError` already maps; reuse the pattern).
- Server messages: `src/lib/new-student.ts` returns English text with a
  `code`; map by `code` in the client, never show `error` to students.
- Put a field-error slot in the student `Field` (from 01).
