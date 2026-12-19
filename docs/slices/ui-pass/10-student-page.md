# 10: Student page layout
Status: done (358d6f0)
Blocked by: none
Type: AFK
Findings: O15, O16, O17, D5, D15a

## What it delivers
The student page puts the daily work first, uses the full width for course
history, and shows basic contact details without scrolling.

## Acceptance
- [x] D5: section order is Flags (when any) → Course history → Status → Add
      past course history → Profile → Change history. Browser test reads the
      section headings in order, as Teacher and as Super Admin.
- [x] D5: the header under the student's name shows status, phone and email
      (primary; "—" when missing) next to the existing badges. Browser test,
      360px + 1280px.
- [x] O15, 1280px: Course history spans the full content width; a term label
      such as "2026-2027: Fall 3 (11-12/2026)" fits on one line and course
      codes never break inside the code. Browser test.
- [x] O17, 1280px: no "Result" label inside each row (the column header is
      enough); at 360px each row still labels its fields. Browser test.
- [x] O16, 1280px: in Add past course history the Term and Course dropdowns
      show their full selected text (no clipping). Browser test comparing
      `scrollWidth` ≤ `clientWidth` on each select.
- [x] D15a: staff descriptions say "Teachers, Admins and Super Admins can…"
      instead of "Teacher+ can…". Browser test: no "Teacher+" text on the
      student page.
- [x] Existing tests still pass (`student-directory.spec.ts`,
      `existing-form-staff.spec.ts`, `tests/db/student-page.test.ts`).

## Notes
- `students/[id]/page.tsx` (section order, `SettingsSection` with
  `max-w-md` squeezes the history table; give history a full-width layout),
  `students/student-forms.tsx`, `change-history.tsx`.
