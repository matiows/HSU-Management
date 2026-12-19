# 10: Hide empty profile fields
Status: done (commit b93eaab, PR #16)
Blocked by: none
Type: AFK
Problems: 12

## What it delivers
The profile shows only what is known, so staff can scan it.

## Acceptance
- [x] Empty profile fields are not shown, and no line lists them.
- [x] Phone and email always show, with "Not on file" when empty: in the
      profile, the student page header and the directory list.
- [x] The edit form still shows every field.
- [x] Tests that expect "—" are updated.

## Notes
- `students/[id]/page.tsx` (`display`, `ProfileField`), `student-row.tsx`,
  `formatDateOfBirth` fallback in `student-directory-rules.ts`.
- Replaces the Slice 4 decision to show all imported fields.
- Also found and fixed: the Existing form showed "Registering as {name} · —"
  and an empty Email line on the thank-you page for a student without an email.
  Both now leave it out (owner, 20 Dec 2026).
- On phones the directory list has no column headers, so a missing one reads
  "Phone: Not on file" / "Email: Not on file".
- Left alone: "—" as the blank choice in dropdowns, and "…" for a term without
  dates (Term dates slice).
