# 09: Directory list, filters and batch
Status: done (48bc15b)
Blocked by: none
Type: AFK
Findings: O13, O14, O21, D4, D13, D15b

## What it delivers
The student directory reads cleanly at desktop width, filters apply as soon
as they change (and fold on phones), and batch mode shows the result staff
are about to change and how many are selected.

## Acceptance
- [x] O13, 1280px: "Withdrawal submitted" never overlaps the next column
      (status column wide enough, or the badge wraps). Browser test with a
      withdrawal-submitted student: badge and latest-course boxes don't
      intersect.
- [x] O14, 1280px: the latest-course cell shows the course on one line and
      "term · result" on a second line; the full term label is readable (no
      cut inside the term label at 1280px). Browser test.
- [x] D13: changing Status, Course, Term or Result updates the list without
      clicking Apply (URL query updates, page 1). Search still applies on
      Enter or Apply. Browser test, desktop.
- [x] D13, 360px: filters are folded behind a "Filters" button; with two
      filters set it reads "Filters (2)"; tapping opens them. The first
      student row is visible in the first 740px. Browser test, phone.
- [x] D4, Teacher, course + term filters set: the last column is headed
      "Result in {course} · {term}" and shows each row's result for that
      course and term (Not set / Passed / Failed). Without both filters the
      normal latest-course column shows. Database test for the list data +
      browser test.
- [x] D15b: the batch button reads "Set result for {n} selected" and updates
      as boxes are ticked; with none ticked it is disabled with "Select
      students first". The confirm popup still shows the count. Browser test
      (`student-directory.spec.ts`).
- [x] O21, 1280px: the "Select all on this page" tick, the result dropdown
      and the button sit on one aligned row. Browser test (same top within
      4px).
- [x] Existing tests still pass (`student-directory.spec.ts`,
      `tests/db/students-directory.test.ts`, `batch-results.test.ts`).

## Notes
- `students/page.tsx`, `students/batch-results.tsx`,
  `src/lib/students.ts` (`listDirectory`: add the filtered registration's
  result when course + term are set), `student-directory-rules.ts`.
- Leave the order of the terms in the Term filter as it is: it changes in
  `docs/slices/term-dates/02-term-order.md`.
- Staff text is English; no i18n.
