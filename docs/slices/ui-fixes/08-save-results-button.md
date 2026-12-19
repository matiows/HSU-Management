# 08: Course history: one Save results button
Status: done (commit 3fc5060, PR #16)
Blocked by: 01, 03
Type: AFK
Problems: 11

## What it delivers
Staff change one or more results and save them together, in rows that line up.

## Acceptance
- [x] No save button per row. One "Save results" button at the top right of
      Course history, always visible. Greyed out until a result changes, then
      it counts them: "Save 1 result", "Save 2 results".
- [x] Changed rows are marked. Setting a result back to its saved value removes
      the mark.
- [x] The confirm popup lists each change (course, term, old → new).
- [x] All changes are saved together or none are. Each result gets its own
      audit row, and the conflict checks run for each. Database test for both.
- [x] The message appears beside the button (ticket 01).
- [x] Course name, result and choice sit on one line, and so do the second
      lines below them. Below 1024px the rows stack as today.
- [x] Status: "Save status" is also always visible, greyed out until the
      status changes. Other save buttons stay as they are.
- [x] Teachers, Admins and Super Admins only; refused on the server for
      Assistants.

## Notes
- `students/[id]/page.tsx`, `ResultForm` and `StatusForm` in
  `student-forms.tsx`, `setResultAction`, and the shared result path in
  `src/lib/students.ts` (also used by batch results).
