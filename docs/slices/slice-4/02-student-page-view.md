# 02: Student page (view)
Status: done (https://github.com/matiows/HSU-Management/pull/9)
Blocked by: 01
Type: AFK

## What it delivers

Read-only student page: profile fields and course history. All directory roles
can open it. Edit controls are not wired yet (later tickets).

## Acceptance

- [x] `/students/[id]` (or chosen path) shows the student or a clear not-found.
- [x] Profile shows imported fields: name parts, phones, emails, gender, date
      of birth, address, education, church role/parish, program, application
      term / id, status, source. Telegram fields are hidden. Source and
      application id are visibly read-only.
- [x] Course history: newest first; each row shows term, course, result, and
      choice label. Empty history shows a plain empty state.
- [x] Assistant can open the page and sees no edit controls (or controls are
      absent until later tickets add them for other roles only).
- [x] Database + browser tests: open a seeded student with and without
      registrations; Assistant can view.

## Notes

- Choice labels in English staff UI (map `RegistrationChoice` to plain words).
- Result labels: Not set / Passed / Failed.
- Reuse `PageHeader` / `SettingsSection` / `StatusBadge` where they fit.
- List row from ticket 01 must link here.
