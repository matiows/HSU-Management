# 04: Wizard UI: feedback, term + cards + payment, scholarship
Status: done (branch slice-6-existing-form, commit SHA_PENDING)
Blocked by: 02, 03
Type: AFK

## What it delivers

The rest of the student journey after picking: feedback step, course step
(term if several, course cards, payment with the scholarship tick), the
scholarship questions, submit and redirect to thank-you.

## Acceptance

- [x] Feedback step only when the student has a previous registration:
      "How was {course}?" 1–5 + comment (counter near 1000), Skip and Next.
- [x] Course step: term picker only when more than one eligible open term
      (terms already registered hidden); cards for that term with neutral
      wording; a single card preselected; changing term recomputes cards.
- [x] Payment block identical to the New form (fee in Birr/ብር, why-note,
      banks, receipt upload with Next blocked until upload finishes).
- [x] "I already have a scholarship from St. Philip College" above "consider
      me", with the always-visible warning; tick → confirm popup ("Are you
      sure you have a scholarship?" + consequence); stays ticked only on
      Confirm. Ticking one of the two unticks and greys out the other.
- [x] Receipt required unless one of the two is ticked.
- [x] Scholarship questions step only with "consider me" (same as New form).
- [x] Back between steps keeps answers; Submit disabled after first click;
      success → `/register/existing/thanks/{token}`.
- [x] Browser tests (Amharic and English, desktop + 360px): next-course pay
      path; failed student picks retake; tick path with popup and no
      receipt; consider-me path.

## Notes

- Extract the payment block, confirm popup and scholarship step from
  `src/app/(student)/register/new/new-form-wizard.tsx` into shared
  components; the New form must keep passing its tests.
- Working copy in `docs/decisions.md`; text only in i18n files.

- Built: `register/existing/existing-steps.tsx` (feedback → course step →
  scholarship questions → submit; `key` = student id so "search again"
  starts over), `submitExistingFormAction` in `register/existing/actions.ts`,
  page passes banks + payment notes. Shared with the New form in
  `register/shared/`: `receipt-actions.ts` (temp upload / remove, moved from
  `register/new/actions.ts`) and `payment-parts.tsx` (`useReceiptUpload`,
  `PaymentBlock`, `TickBox`, `TickConfirmDialog`, `ScholarshipQuestions`).
- Rules added: `selectedCardAfterTermChange` (only card → it; else keep the
  tapped course if offered; else none), `feedbackCounterVisible`.
- Owner (18 Dec 2026): Skip discards typed feedback; scale line under the
  1–5 buttons ("1 = poor · 5 = excellent").
- A failed submit with ALREADY_REGISTERED / UNAVAILABLE / INELIGIBLE_* reloads
  the pick state (block screen or fresh cards) and shows
  `existingForm.errors.choiceChanged`; VALIDATION codes map to copy.
- Tests: `e2e/existing-form-wizard.spec.ts` (5 tests × desktop + phone),
  rule tests in `tests/rules/existing-student-rules.test.ts`, "registered
  term hidden" in `tests/db/existing-student-search.test.ts`.
  `removeTestData` (`e2e/helpers.ts`) now also deletes staff flags.
