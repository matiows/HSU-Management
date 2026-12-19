# 06: Existing form: search, cards, contacts
Status: done (50d11d5)
Blocked by: 01
Type: AFK
Findings: O9, O12, D6

## What it delivers
On the Existing form the chosen course card is unmistakable, the search hint
doesn't repeat the error, and the support contacts move from the top of every
step to the bottom of the page.

## Acceptance
- [x] O9, both languages, 360px + 1280px: each course card shows a radio mark;
      the chosen card's mark is filled (not colour of the border alone).
      `aria-checked` unchanged. Browser test (`existing-form-wizard.spec.ts`).
- [x] O12: typing 2 letters and searching shows only the too-short message
      under the box (the hint is hidden while it shows); typing again brings
      the hint back. Browser test (`existing-form-find.spec.ts`).
- [x] D6, both languages, 360px: after picking a student, the top box shows
      only "Registering as {name} · {email}", "Not you? Search again" and the
      change-details line; the support contacts appear once, at the bottom of
      the page, on every step and on the block screens. Browser test: the
      first course card is visible in the first 740px of the course step.
- [x] Existing tests still pass (update any that expect contacts in the top
      box).

## Notes
- `register/existing/course-cards.tsx`, `find-yourself.tsx`,
  `existing-form-wizard.tsx` (the `SupportContacts` inside the
  `registering-as` box).
- Check `docs/decisions.md` for a newer student-form layout decision (D20)
  before building.
