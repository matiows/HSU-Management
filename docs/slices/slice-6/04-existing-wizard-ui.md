# 04: Wizard UI: feedback, term + cards + payment, scholarship
Status: todo
Blocked by: 02, 03
Type: AFK

## What it delivers

The rest of the student journey after picking: feedback step, course step
(term if several, course cards, payment with the scholarship tick), the
scholarship questions, submit and redirect to thank-you.

## Acceptance

- [ ] Feedback step only when the student has a previous registration:
      "How was {course}?" 1–5 + comment (counter near 1000), Skip and Next.
- [ ] Course step: term picker only when more than one eligible open term
      (terms already registered hidden); cards for that term with neutral
      wording; a single card preselected; changing term recomputes cards.
- [ ] Payment block identical to the New form (fee in Birr/ብር, why-note,
      banks, receipt upload with Next blocked until upload finishes).
- [ ] "I already have a scholarship from St. Philip College" above "consider
      me", with the always-visible warning; tick → confirm popup ("Are you
      sure you have a scholarship?" + consequence); stays ticked only on
      Confirm. Ticking one of the two unticks and greys out the other.
- [ ] Receipt required unless one of the two is ticked.
- [ ] Scholarship questions step only with "consider me" (same as New form).
- [ ] Back between steps keeps answers; Submit disabled after first click;
      success → `/register/existing/thanks/{token}`.
- [ ] Browser tests (Amharic and English, desktop + 360px): next-course pay
      path; failed student picks retake; tick path with popup and no
      receipt; consider-me path.

## Notes

- Extract the payment block, confirm popup and scholarship step from
  `src/app/(student)/register/new/new-form-wizard.tsx` into shared
  components; the New form must keep passing its tests.
- Working copy in `docs/decisions.md`; text only in i18n files.

## Next: ticket 04, starting at tests first (handoff, 18 Dec 2026)

Tickets 01–03 are done on `slice-6-existing-form`. Where things stand:

- `src/app/(student)/register/existing/existing-form-wizard.tsx` has the
  search (`find-yourself.tsx`) and the picked state: "Registering as" +
  "search again" + block messages. An OK pick shows a placeholder
  `existing-ok` block with a no-op Continue: replace it with the feedback →
  course/payment → scholarship steps.
- The pick state (`ExistingPickState` in `src/lib/existing-student.ts`,
  `kind: "ok"`) already carries `previous` (feedback is about it; null → no
  feedback step) and `terms[]` (eligible open terms, registered ones already
  hidden), each with `fee` and `cards[]` (`courseId`, `termCourseId`, names,
  `kind` starter / next / again, `choice`).
- Submit: `submitExistingStudentForm` (`ExistingFormSubmitInput`: studentId,
  termId, courseId, feedback {rating, comment}, considerMe, hasScholarship,
  bank, temp receipt fields, scholarshipAnswers). Add a server action in
  `register/existing/actions.ts`; success → `result.value.thankYouPath`
  (`/register/existing/thanks/{token}`; that page is ticket 05, so the
  browser test can assert the URL only). Error codes listed in ticket 03.
- Page needs banks + payment notes like `register/new/page.tsx`.
- Extract from `register/new/new-form-wizard.tsx` into shared components:
  the payment block (fee → note → banks → receipt upload with
  `createReceiptTempUploadAction` / `removeReceiptTempAction` from
  `register/new/actions.ts`), the "consider me" confirm dialog and the
  scholarship step. Re-run `e2e/new-form*.spec.ts` and
  `tests/db/new-student-*.test.ts` after.
- Rules to use: `parseExistingPayment`, `parseFeedback`,
  `FEEDBACK_COMMENT_MAX`, `scholarshipCounterVisible` (counter near 1000).
- Show `existingForm.picked.contactToChange` (owner-approved) under the
  "Registering as" header, with the support contacts.
- Text: add to `existingForm` in `src/i18n/am.ts` / `en.ts` (working copy in
  `docs/decisions.md`: tick, warning, popup, cards, feedback); use
  `fillText` from `@/i18n` for `{course}`.
- Browser tests: use `e2e/existing-helpers.ts` (`useOwnNetwork`,
  `ensureSupportContacts`, `createExistingStudent`, `addPastRegistration`,
  `findAndPick`). For deterministic cards, give the student history on
  courses made with `createTestCourses` (consecutive, so "next" is known) and
  an open term (`createTestTerm(..., { opensAt: past })`) with only those
  courses. Never change global data in desktop/phone tests; anything that
  must goes in a `*.global.spec.ts` file (runs last, alone).
- Full browser runs: `npx dotenv -e .env -o -- env CI=1 npx playwright test`
  (`next dev` is flaky under parallel load).
