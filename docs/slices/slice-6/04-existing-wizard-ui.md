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
