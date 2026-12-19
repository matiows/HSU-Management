# 12: Staff date dropdowns
Status: todo
Blocked by: none (run after 10 and 11: same files)
Type: AFK
Findings: D19

## What it delivers
Staff enter every date with three dropdowns (day, month name, year), so no
date can be read the wrong way round.

## Acceptance
- [ ] One shared date control: day (1–31), month ("Jan" … "Dec"), year, plus
      an empty choice when the date is optional. Rule test: building and
      parsing `YYYY-MM-DD` from the three parts; invalid days (31 Feb) are
      refused with a clear message.
- [ ] Used for: new term start / end, term detail start / end, the opening
      and closing dates in the term schedule (with the existing hour / minute
      / AM-PM dropdowns), and the student date of birth (Super Admin).
      Browser test for each form, 1280px + 360px, saving and reloading shows
      the same date.
- [ ] Existing rules kept: picking an opening date with no time still fills
      12:00 AM, closing 11:59 PM (`docs/decisions.md` → Opening registration).
      Existing browser tests updated to the new control and still pass
      (`terms-courses.spec.ts`, `student-directory.spec.ts`).

## Notes
- Native date inputs today: `terms-courses/term-forms.tsx` (lines with
  `type="date"`), `students/student-forms.tsx` (date of birth).
- The Term dates slice (`docs/slices/term-dates/`) builds on this control: it
  makes term start / end required and lists several terms on one page.
- Not decided yet: which years each year dropdown offers (date of birth,
  term dates). Ask the owner before building.
