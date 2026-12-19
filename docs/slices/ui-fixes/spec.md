# UI fixes: second review (owner, 19 Dec 2026)

## Goal

Fix the 12 problems the owner found after the UI pass, and fix each one
everywhere it occurs, not only on the page where it was seen. Staff always see
whether an action worked, dates and dropdowns are readable, and the bars stay
still.

## Decisions

`docs/decisions.md` → **UI fixes, second review (owner, 19 Dec 2026)**.

## Problems

| # | Problem | Seen on | Ticket |
|---|---------|---------|--------|
| 1 | No show / hide icon on password fields | Password fields | 07 |
| 2 | Month cut off or covered in the date dropdowns | Terms and courses | 05 |
| 3 | Date boxes sit lower than the time boxes | Opens / Closes rows | 05 |
| 4 | Nothing said the save worked | Term → Save changes | 01 |
| 5 | Top bar scrolls away | Both student forms | 06 |
| 6 | Top bar moves with the Apple bounce | Staff site | 06 |
| 7 | Dropdown arrow too close to the right edge | Directory filters | 03, 04 |
| 8 | Glass look of open dropdowns | Directory | 03, 04 |
| 9 | Messages are not one clear set | Whole site | 01, 02 |
| 10 | Scholarship claim box looks like plain information | Student page | 09 |
| 11 | Course history rows misaligned; a save button per row | Student page | 08 |
| 12 | Too many empty fields in the profile | Student page | 10 |

## Done when

- Every action that saves, sends, deletes or changes something shows a clear
  result next to the button that was pressed.
- No page shows the browser's own dropdown list, on computers or phones.
- Dates are fully readable at 360px and 1280px, with boxes in one line.
- Both top bars stay in place, with no empty space when pulling past the end.
- Every password field can show what was typed.
- The student page has one "Save results" button, warning-style flag boxes and
  no rows for empty profile fields.

## Out of scope

- Real actions on a scholarship claim (grant, payment link, cancel): asked in
  the Slice 7 and 8 grills (`docs/v1-plan.md`).
- Required term dates and the other Term dates rules: that slice comes next.
- The student form redesign (D20, owner's separate chat).
- Database changes. No migrations.

## Tickets

| # | Ticket | Problems | Blocked by | Type |
|---|--------|----------|------------|------|
| 01 | [Messages and save confirmations, staff site](01-messages-and-confirmations.md) | 4, 9 | none | AFK |
| 02 | [Messages on the student forms](02-student-messages.md) | 9 | 01 | AFK |
| 03 | [Our own dropdown, staff site](03-dropdown-staff.md) | 7, 8 | none | AFK |
| 04 | [Our own dropdown, student forms](04-dropdown-student.md) | 7, 8 | 03 | AFK |
| 05 | [Date and time boxes](05-date-and-time-boxes.md) | 2, 3 | 03 | AFK |
| 06 | [Fixed bars, no bounce](06-fixed-bars-no-bounce.md) | 5, 6 | none | AFK |
| 07 | [Show password](07-show-password.md) | 1 | none | AFK |
| 08 | [Course history: one Save results button](08-save-results-button.md) | 11 | 01, 03 | AFK |
| 09 | [Flag boxes as warnings](09-flag-boxes.md) | 10 | 01 | AFK |
| 10 | [Hide empty profile fields](10-empty-profile-fields.md) | 12 | none | AFK |

## Build order

01, 03, 06 and 07 first, then 02, 04, 05, 08, 09 and 10. Tickets 08, 09 and 10
all edit the student page, so build those one after another. The Term dates
slice starts after this one.

Branch: `ui-fixes-plan`, which also holds this plan. Everything goes into
[PR #16](https://github.com/matiows/HSU-Management/pull/16); the owner merges
it once, when all tickets are done.
