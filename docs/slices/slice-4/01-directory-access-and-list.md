# 01: Directory access and list
Status: done (https://github.com/matiows/HSU-Management/pull/8)
Blocked by: none
Type: AFK

## What it delivers

Staff sidebar item **Student directory** for all four roles; list page at a
stable path (e.g. `/students`) with search, filters, sort, and pagination.
Replaces the old "Pass/fail and status" Coming soon link.

## Acceptance

- [x] Section permission: every role can open the directory; direct URL works
      for Teacher, Assistant, Admin, Super Admin; unauthenticated users are
      sent to sign-in.
- [x] Sidebar and staff home show "Student directory" (not "Pass/fail and
      status"); breadcrumbs work via `TRAILS`.
- [x] List shows all students when opened, 50 per page, newest activity first
      (max of student `updatedAt` and latest registration `createdAt` /
      `updatedAt` as decided).
- [x] Search: partial match on first / middle / last name, primary and
      secondary email, primary and secondary phone; phone compares digits only.
- [x] Filters: status; catalog course; term; result. Course / term / result use
      AND and match any registration; status filters the student.
- [x] Columns: name, phone, email, status, latest course + term + result.
      Empty latest course shows a clear empty state in that cell.
- [x] Clicking a row goes to the student page route (page itself may be a
      stub until ticket 02).
- [x] Rule tests for search/phone digit normalisation and filter matching;
      database tests for list query; browser test: sign in as Assistant, open
      directory, search, filter, see paginated rows.

## Notes

- Extend `src/lib/permissions.ts`: add a `studentDirectory` section for all
  roles; retire or stop linking the old `resultsStatus` "Coming soon" entry
  (edit rights stay role-checked in later tickets, not via that sidebar item).
- Copy patterns from `terms-courses` list pages and `PageHeader`.
- Pure helpers in something like `src/lib/student-directory-rules.ts`; server
  reads in `src/lib/students.ts` (or similar).
- No mutations in this ticket.
