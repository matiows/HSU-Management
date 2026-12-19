# 09: Flag boxes as warnings
Status: done (commit 5a9b189, PR #16)
Blocked by: 01
Type: AFK
Problems: 10

## What it delivers
Scholarship claims and result conflicts look like something to act on, and say
what the button does.

## Acceptance
- [x] Both boxes use the warning style from ticket 01. (Each flag is a
      warning `Message`; the small flag lines on Course history rows moved
      from red to the same warning colour and icon.)
- [x] Scholarship claim: "Says they have a scholarship, but none is on file",
      course and term, whether a receipt was uploaded, and whether the
      registration is on hold. (Owner, 20 Dec 2026: on hold exactly when no
      receipt came with it. "No receipt uploaded" + "On hold until they pay or
      a scholarship is found", or "Receipt uploaded, waiting for review" +
      "Not on hold: they paid". `claimPaymentLines`.)
- [x] The button says "Mark as checked" in both boxes, with a line under it:
      "This only removes the reminder. It doesn't change the registration or
      message the student." The popup, message and change history match.
      (Popup "Mark this result conflict / scholarship claim as checked?" with
      the line; message "Result conflict / Scholarship claim marked as
      checked."; history "Marked a result conflict / scholarship claim as
      checked". Audit action names are unchanged, so old entries read the
      same way.)
- [x] The note field opens only from "Add a note". The note is still optional
      and saved as today. (Label "Note (optional)"; stays open after an
      error.)
- [x] Who can press it stays the same: claims Admin and Super Admin, conflicts
      Teacher and up. Others see the warning without the button.

## Notes
- `students/[id]/page.tsx`, `ResolveConflictForm` and
  `ResolveScholarshipClaimForm` in `student-forms.tsx`,
  `student-page-rules.ts`, `student-audit-rules.ts`.
- Real actions come with Slices 7 and 8 (`docs/v1-plan.md`).
