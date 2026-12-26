# 02: One source of term order
Status: done (80022f9, conflict check on added history ef7c0dc, browser tests abd720c)
Blocked by: 01
Type: AFK

## What it delivers
One shared rule says whether a term is open, current, upcoming or past and
which of two terms is later. Every list uses it, in the order that suits its
job.

## Acceptance
- [x] Rule tests for the term's state today, in Addis Ababa time, including
      the first and last day, a gap between terms, and open + current.
- [x] Terms tab: open → current → upcoming (soonest first) → past (newest
      first). Replaces `sortTermsForList` (UI pass 11).
- [x] Directory Term filter: open → current → past (newest first) → upcoming.
- [x] Add past course history offers only terms that have started, current
      first, then past newest first. The server refuses an upcoming term.
- [x] Student page history: newest term first. Editing an old result doesn't
      move it. Database test: rows added and edited out of order.
- [x] Directory "latest course" = the student's newest term. The order of
      students in the directory stays by last activity, as today.
- [x] Result-conflict warnings: "later" = later term, not added later.
      Database test: history added in the wrong order.
- [x] Feedback question uses the same order (replaces `compareTermsNewer`), but
      only among terms that have started: never about a course that hasn't
      begun. No started term: no feedback step. Rule and database tests.
- [x] Student forms list open terms by start date, soonest first.
- [x] Existing tests pass; update those that assert an old order.

## Notes
- `terms.ts` (`listTerms`), `students.ts` (`directoryFilterOptions`,
  `getStudentPage`, `listDirectory`, `syncResultConflictFlags`,
  `addPastHistory`), `student-directory-rules.ts` (`latestRegistration` by
  edit time), `existing-student-rules.ts`, `existing-student.ts`,
  `new-student.ts`.
- Every term has dates (ticket 01), so there is no fallback to the label.
- "Only started terms" is for the feedback question alone. `furthestCourse`
  also calls `latestRegistration` (newest attempt at a course) and keeps
  counting upcoming terms.
- Existing conflict flags aren't recalculated; they change when a result is
  next saved, as today.
- Built: the shared rule is in `term-rules.ts` (`docs/codebase.md` → Order of
  terms). Several open terms, and upcoming terms in the Term filter, go soonest
  start first. Add past course history now runs the result-conflict check,
  because a row can be added for a term before an existing one.
