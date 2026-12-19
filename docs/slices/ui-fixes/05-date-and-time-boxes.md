# 05: Date and time boxes
Status: done (commit ae90884, PR #16)
Blocked by: 03
Type: AFK
Problems: 2, 3

## What it delivers
Every date is fully readable and lines up with the time beside it.

## Acceptance
- [x] Day, month and year are fully readable, with no overlap, at 360px, 768px,
      1280px, and the narrowest width of each panel they sit in.
- [x] In Opens / Closes, the label, date boxes and time boxes share one line.
      Where there is no room, the time goes on its own line below.
- [x] Uses the dropdown from ticket 03, including hour, minutes and AM / PM.
- [x] Every place is checked: new term and term details (start, end), schedule
      (opens, closes), student date of birth.
- [x] Browser test measures that no box overlaps another and no chosen text is
      cut off. The earlier tests only checked the value.
- [x] No `<select>` is left in the staff site.

## Notes
- `src/components/date-select.tsx` (day and year have a fixed width, month
  gets what is left), `TimeRow` in `terms-courses/term-forms.tsx`.
- Date rules stay as they are (decisions → D19). The Term dates slice reuses
  this control.
