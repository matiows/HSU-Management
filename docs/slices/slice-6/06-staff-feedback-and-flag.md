# 06: Staff side: feedback on history, scholarship flag
Status: todo
Blocked by: 03
Type: AFK

## What it delivers

On the staff student page: the feedback a student gave shown on the course
history row it is about, and the "I already have a scholarship" flag shown
and resolvable by Admin + Super Admin.

## Acceptance

- [ ] Course-history row shows feedback about it (rating x/5 + comment, and
      the registration it came with), visible to every directory role.
- [ ] `SPONSORSHIP_CLAIM_MISMATCH` flag shows on the student page and on the
      registration's history row, labelled "Claims a scholarship: none on
      file".
- [ ] Admin and Super Admin can resolve it (optional short note, audited);
      Teacher and Assistant see it without the Resolve control; a direct
      attempt by them is refused on the server.
- [ ] Database tests: resolve by Admin, refusal for Teacher / Assistant,
      audit row; browser test: Admin resolves a flag.

## Notes

- Pattern: `resolveResultConflict` in `src/lib/students.ts` and the flag UI
  on the student page. Add a permission helper in `src/lib/permissions.ts`.
