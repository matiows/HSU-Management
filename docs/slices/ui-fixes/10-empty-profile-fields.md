# 10: Hide empty profile fields
Status: todo
Blocked by: none
Type: AFK
Problems: 12

## What it delivers
The profile shows only what is known, so staff can scan it.

## Acceptance
- [ ] Empty profile fields are not shown, and no line lists them.
- [ ] Phone and email always show, with "Not on file" when empty: in the
      profile, the student page header and the directory list.
- [ ] The edit form still shows every field.
- [ ] Tests that expect "—" are updated.

## Notes
- `students/[id]/page.tsx` (`display`, `ProfileField`), `student-row.tsx`,
  `formatDateOfBirth` fallback in `student-directory-rules.ts`.
- Replaces the Slice 4 decision to show all imported fields.
