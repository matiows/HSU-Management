# 02: One source of term order
Status: todo
Blocked by: 01
Type: AFK

## What it delivers
One shared rule says whether a term is open, current, upcoming or past and
which of two terms is later. Every list uses it, in the order that suits its
job.

## Acceptance
- [ ] Rule tests for the term's state today, in Addis Ababa time, including
      the first and last day, a gap between terms, and open + current.
- [ ] Terms tab: open → current → upcoming (soonest first) → past (newest
      first). Replaces `sortTermsForList` (UI pass 11).
- [ ] Directory Term filter: open → current → past (newest first) → upcoming.
- [ ] Add past course history offers only terms that have started, current
      first, then past newest first. The server refuses an upcoming term.
- [ ] Student page history: newest term first. Editing an old result doesn't
      move it. Database test: rows added and edited out of order.
- [ ] Directory "latest course" = the student's newest term. The order of
      students in the directory stays by last activity, as today.
- [ ] Result-conflict warnings: "later" = later term, not added later.
      Database test: history added in the wrong order.
- [ ] Feedback question uses the same order (replaces `compareTermsNewer`), but
      only among terms that have started: never about a course that hasn't
      begun. No started term: no feedback step. Rule and database tests.
- [ ] Student forms list open terms by start date, soonest first.
- [ ] Existing tests pass; update those that assert an old order.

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
