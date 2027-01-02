# 02: Results missing and late results
Status: done (2 Jan 2027; 7c06e8c, 356e2d2, 8e824a6)
Blocked by: 01
Type: AFK

## What it delivers
Teachers and Admins see on Home which results are missing after a term ended, and every open
warning about a late result in one list. Today a warning only shows on that student's own page.

## Acceptance
- [x] "16 results missing in Fall 3 · Ended 3 Jan 2027" from the day after the last day (Addis Ababa
      time), not on the last day itself. One line per term, the oldest term first.
- [x] It counts a student whose result is "Not set" and who took the course: paid, covered by a
      scholarship, ticked as enrolled on HSU (also when not paid), or added to the term by staff. Not
      somebody who never paid and was never enrolled, whatever their receipt or application says.
- [x] The directory's Result filter has one more choice, "Not set (took the course)", with the same
      rule; the filter "Not set" stays as it is. A click on the line opens that term with this choice,
      with as many students. It works together with the other filters, and on phones.
- [x] A receipt approved after the term ended: the student is counted from then on.
- [x] A student with any status counts ("Withdrawal submitted" too); once their result is Failed they
      don't.
- [x] The line goes away when the last result is set.
- [x] "2 warnings about late results · oldest waiting 3 days" opens the new list.
- [x] The list: student, the course and term of the result, what it contradicts, since when; the
      oldest first, 50 per page. A student with two warnings has two rows.
- [x] A row opens the student's page. After "Mark as checked" it is gone from the list and from Home,
      also when a changed result or a cancelled registration made the warning go away.
- [x] No warnings: the list says so.
- [x] An Assistant sees neither line, and "You don't have access to this page." on the list.
- [x] Rule, database and browser tests (desktop and 360px).

## Notes
- Warnings are `StaffFlag` rows of type `RESULT_CONFLICT` that aren't resolved;
  `conflictNoteDisplay` gives the text. Claims ("I already have a scholarship") are in Scholarship
  review already: never here.
- The list's address stands under `/students/`: give it its own way back in `TRAILS`
  (`staff-shell.tsx`), or it reads "Student".
- Role check: `canAccess(role, "resultsStatus")`.
- "Took the course" is one pure rule, used by the count and by the directory's filter. Setting a
  result offers the same three choices as today, never the new one.
- No migration: `StaffFlag` has the index it needs.
