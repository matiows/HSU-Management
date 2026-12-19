# 09: Flag boxes as warnings
Status: todo
Blocked by: 01
Type: AFK
Problems: 10

## What it delivers
Scholarship claims and result conflicts look like something to act on, and say
what the button does.

## Acceptance
- [ ] Both boxes use the warning style from ticket 01.
- [ ] Scholarship claim: "Says they have a scholarship, but none is on file",
      course and term, whether a receipt was uploaded, and whether the
      registration is on hold.
- [ ] The button says "Mark as checked" in both boxes, with a line under it:
      "This only removes the reminder. It doesn't change the registration or
      message the student." The popup, message and change history match.
- [ ] The note field opens only from "Add a note". The note is still optional
      and saved as today.
- [ ] Who can press it stays the same: claims Admin and Super Admin, conflicts
      Teacher and up. Others see the warning without the button.

## Notes
- `students/[id]/page.tsx`, `ResolveConflictForm` and
  `ResolveScholarshipClaimForm` in `student-forms.tsx`,
  `student-page-rules.ts`, `student-audit-rules.ts`.
- Real actions come with Slices 7 and 8 (`docs/v1-plan.md`).
