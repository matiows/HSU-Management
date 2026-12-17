# 07: Student change history panel
Status: done (https://github.com/matiows/HSU-Management/pull/9)
Blocked by: 03, 06
Type: AFK

## What it delivers

On the student page, a compact change history: last 20 staff audit entries that
belong to this student (profile, status, registrations, flags), with "show
more". Visible to every role that can open the directory.

## Acceptance

- [x] Panel lists up to 20 recent changes: who, when, what (plain English),
      newest first.
- [x] "Show more" loads the next page of entries for that student.
- [x] Includes changes from status, result, profile edit, history add/delete,
      and flag resolve (once those actions exist).
- [x] Assistant can see the panel; no edit actions on it.
- [x] Db + browser tests: perform a change, open student, see the entry.

## Notes

- `AuditEntry` is keyed by `entityType` + `entityId`. Collect Student id plus
  related Registration / StaffFlag ids (and TermCourse auto-add only if you
  also write a student-scoped audit or link it clearly — prefer auditing the
  registration create as the student-visible event; TermCourse auto-add can
  remain a TermCourse audit for Admins).
- Do not invent a second audit store; query `AuditEntry`.
- Keep copy short; raw JSON before/after can stay collapsed or omitted in V1
  UI if the action label is enough.
