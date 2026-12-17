# 04: Conflict flags
Status: done (https://github.com/matiows/HSU-Management/pull/9)
Blocked by: 03
Type: AFK

## What it delivers

When a saved result contradicts a **later** registration’s course choice,
create a `RESULT_CONFLICT` flag, show it on the student page and history row,
and let Teacher+ resolve it (optional note, audited).

## Acceptance

- [x] Pure rule: given a registration’s new result and later registrations’
      choices, returns whether a conflict exists (and which later registration).
      Cases: next-course after a new Failed; retake / continue-after-fail after
      a new Passed; no flag when the choice still fits; no flag when there is
      no later registration.
- [x] Saving a conflicting result creates an unresolved `StaffFlag` of type
      `RESULT_CONFLICT` (does not rewrite the later registration).
- [x] Student page shows unresolved conflict(s); history row indicates the
      conflict.
- [x] Teacher+ resolve with optional note; `resolved`, `resolvedBy`,
      `resolvedAt` set; audited. Assistant cannot resolve.
- [x] Rule + db + browser tests cover raise and resolve.

## Notes

- Flag type already exists in `prisma/schema.prisma`.
- Keep flag copy plain English on the staff UI.
- No global flags inbox.
