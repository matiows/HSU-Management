# 08: Staff shell, sign-in and phone targets
Status: done (e3b76f4)
Blocked by: none
Type: AFK
Findings: O19, O20

## What it delivers
Staff on phones get a compact sign-in screen and controls big enough to tap.

## Acceptance
- [x] O19, 360px: on `/` the navy panel is at most 140px tall and the "Staff
      sign in" heading starts within the first 300px. Desktop unchanged.
      Browser test (`staff-auth.spec.ts`).
- [x] O20, 360px: these have a tap area ≥ 32px tall and wide: course up /
      down arrows and Edit / Retire (Courses tab), directory Previous / Next,
      breadcrumb links, Home "Manage", "Edit profile fields". Edit and Retire
      are the same width. Browser test measuring bounding boxes
      (`staff-layout.spec.ts` or `terms-courses.spec.ts`).
- [x] Desktop look unchanged: existing `staff-*.spec.ts`,
      `terms-courses.spec.ts`, `student-directory.spec.ts` still pass.

## Notes
- `src/app/(staff)/page.tsx` (sign-in panel), `terms-courses/courses/page.tsx`
  + `row-action.tsx`, `students/page.tsx` (pagination), `staff-shell.tsx`
  (breadcrumbs), `home/page.tsx`, `students/student-forms.tsx` (summary).
