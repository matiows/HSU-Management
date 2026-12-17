# 08: Submit wiring, thank-you status, edit/cancel cleanup
Status: done ([PR #11](https://github.com/matiows/HSU-Management/pull/11))
Blocked by: 06, 07
Type: AFK

## What it delivers

Final New-form submit creates the right rows for pay-only / scholarship-only /
both; thank-you shows a path-specific status line; Edit term updates
`amountExpected` when a pending payment exists; Cancel deletes pending
payment/scholarship rows and the Storage object.

## Acceptance

- [x] Pay-only: requires successful temp receipt; creates Registration with
      `paymentStatus = PENDING_REVIEW`, `PaymentSubmission` (`amountExpected` =
      `amountDue`, optional bank), `StoredFile` after promote (HEIC→JPEG);
      `wantsScholarship` false.
- [x] Scholarship-only: creates `wantsScholarship` true,
      `paymentStatus = AWAITING_SCHOLARSHIP`, `ScholarshipApplication` +
      `ScholarshipApplicationCourse` for starter course; no payment/file.
- [x] Both: pending payment + file + scholarship application;
      `paymentStatus = PENDING_REVIEW`.
- [x] Fee snapshot still full term fee / 0% / full `amountDue` until Slice 8
      grants.
- [x] Thank-you: Track A summary + Edit + contacts + status line for receipt /
      scholarship / both.
- [x] Edit term: re-snapshot fee/`amountDue`; update pending
      `amountExpected`; do not rewrite Storage path/name.
- [x] Cancel: delete registration (+ student if NEW_FORM with no other regs),
      pending payment/scholarship rows, and Storage object; token stops.
- [x] Db + browser tests for the three submit paths and cancel cleanup.

## Notes

- One DB transaction around student/registration/related rows; Storage promote
  ordered so failures don’t leave orphan final objects without rows (or clean
  up on failure).
- Decisions: Track B submit rows, thank-you, edit/cancel.
- Staff Approve → `active` remains Slice 7 (decision already recorded).
