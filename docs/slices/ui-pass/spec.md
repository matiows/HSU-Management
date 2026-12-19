# UI/UX pass: fixes from the 18–19 Dec 2026 review

## Goal

Students on phones can fill in the New and Existing forms without zooming,
see every error next to the field it is about, in their language, and never
lose what they typed by switching language. Staff find, read and update
students faster: full-width course history, results visible in batch mode,
filters that apply straight away, terms in a sensible order, and dates that
can't be misread. Nothing changes what the site records; this pass is layout,
wording and interaction only, except ticket 13 (added by the owner), which
corrects which course the Existing form offers next.

## Decisions

- Every finding, with its id (O1–O21 obvious, D1–D20 discussed), page,
  viewport, severity and fix: `docs/slices/ui-pass/findings.md`.
- The owner's answers to D1–D20: `docs/decisions.md` → **UI/UX pass (owner,
  18–19 Dec 2026)**. In-place updates there: focus colour (Language and
  look), term list order (Terms), Amharic scholarship Q4 (Track B), email
  the edit link (Parked).
- Not built in this pass: D2 (parked: email the edit link later), D12 (no
  step counter, by decision), D20 (the owner redesigns the student forms in a
  separate chat).

## Done when

- On a 360px phone every student form control is at least 44px tall, field
  text is 16px (no iPhone zoom), and field borders are clearly visible.
- Each student error shows under its own field, in the page's language;
  Submit / Continue / Save never sit greyed out without a reason.
- Switching language mid-form keeps what was typed (and an uploaded receipt).
- Banks show one per block with a Copy button; the file control disappears
  after a successful upload.
- Thank-you, edit and cancelled pages follow D9–D11; Amharic uses "ተርም".
- A wrong address shows the branded two-language page with contacts.
- Keyboard focus is visible everywhere (navy on light, gold on navy).
- Staff: directory badges and latest-course cells don't overlap or cut off;
  batch mode shows the filtered result and "Set result for {n} selected";
  filters apply on change and fold on phones; the student page follows the
  D5 order with phone and email in the header; the terms list puts open
  terms first; dates are entered with day / month / year dropdowns; staff
  controls on phones are at least 32px.
- Existing browser and rule tests still pass, updated where a ticket
  deliberately changes what they check.

## Out of scope

- A new layout for the student forms (D20, owner's separate chat). Tickets
  01, 04 and 06 touch the same pages: before building them, check
  `docs/decisions.md` for a newer student-form layout decision and skip any
  item it already covers.
- Emailing the edit link (parked), a step counter (declined), payment tab
  wording (owner kept it), any database change. No migrations in this pass.

## Tickets

| # | Ticket | Findings | Blocked by | Type |
|---|--------|----------|------------|------|
| 01 | [Student look and focus](01-student-look-and-focus.md) | O1, O5, O8, O11, D3 | none | AFK |
| 02 | [Student errors and buttons](02-student-errors-and-buttons.md) | O2, O3, O4, O6, O7 | 01 | AFK |
| 03 | [Language switch keeps answers](03-language-switch-keeps-answers.md) | D1 | none | AFK |
| 04 | [Payment block: banks and upload](04-payment-block.md) | D7, D8 | 01 | AFK |
| 05 | [Thank-you pages and student wording](05-thank-you-and-wording.md) | O10, D9, D10, D11, D16, D17 | 02 | AFK |
| 06 | [Existing form: search, cards, contacts](06-existing-form-parts.md) | O9, O12, D6 | 01 | AFK |
| 07 | [Branded not-found page](07-not-found-page.md) | D18 | none | AFK |
| 08 | [Staff shell, sign-in and phone targets](08-staff-shell-and-targets.md) | O19, O20 | none | AFK |
| 09 | [Directory list, filters and batch](09-directory-list.md) | O13, O14, O21, D4, D13, D15b | none | AFK |
| 10 | [Student page layout](10-student-page.md) | O15, O16, O17, D5, D15a | none | AFK |
| 11 | [Terms list](11-terms-list.md) | O18, D14 | none | AFK |
| 12 | [Staff date dropdowns](12-staff-date-dropdowns.md) | D19 | none | AFK |
| 13 | [Next course by course order](13-next-course-by-course-order.md) | none (found while building 11) | none | AFK |

D15 is split: D15a ("Teacher+" wording, student page) in 10, D15b (batch
count) in 09.

## Build order

Two tracks that can run side by side (different files):

- **Student track:** 01 first. Then 02, 04, 06 and 07 in parallel (07 can
  also start right away). Then 03 and 05 after 02 (03 has no real blocker
  but edits the same wizard files as 02, so run it after 02, not alongside).
- **Staff track:** 08, 09, 10 and 11 in parallel from the start. 12 last
  (it edits the term forms and the student profile form that 10 and 11 also
  touch).

Branch: `ui-pass` (one PR per ticket, or one branch for the pass; the owner
merges). No migrations, so nothing goes to production before a merge.

## Build prompt (one fresh chat per ticket)

> Build ticket `docs/slices/ui-pass/NN-name.md` and nothing else. Follow
> `docs/workflow.md` (Build rules). If anything isn't decided, stop and ask me.

## Status

All 13 tickets done, 19 Dec 2026; waiting for the owner to merge
[PR #15](https://github.com/matiows/HSU-Management/pull/15). No migrations. Next: Term dates and order
(`docs/slices/term-dates/`), then Slice 7.
