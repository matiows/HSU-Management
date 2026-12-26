# 01: See and approve receipts
Status: done (branch slice-7-payments, commits 974d884 to 289dab8; its migration is on production)
Blocked by: none
Type: AFK

## What it delivers
The Payment review page: staff see waiting receipts, open one and approve it.
Released on its own, because students are already sending receipts.

## Acceptance
**List** (`/payments`)
- [x] "Payment review" in the sidebar and on the home page works for Assistant,
      Admin and Super Admin. A Teacher doesn't see it; a direct visit shows "no
      access".
- [x] Tab "To review", with the number waiting: oldest first; each row shows the
      student, term, course and how long it has waited. Empty: "No receipts to
      review."
- [x] Tab "Reviewed": newest first, 50 per page, with who approved it and when.

**One receipt**
- [x] The receipt is shown large: pictures on the page, a PDF on the page or in a
      new tab. Beside it: student (link to their page), phone, email, term,
      course, amount due, the bank they picked (or "Not picked"), when it came
      in, and earlier receipts of the same registration.
- [x] The file opens only for signed-in staff who may review payments, through an
      address that stops working within minutes.
- [x] Approve, and "Approve & next", which opens the next oldest one. After the
      last one: back on the list with "All receipts are reviewed."

**What approving does**
- [x] The receipt and the registration become paid. The student becomes Active,
      unless Graduated. The edit link ends. One history entry holds all of it.
- [x] Two people approve at the same moment: it counts once; the second reads who
      already reviewed it. Cancelled by the student meanwhile: "This registration
      was cancelled."
- [x] The status from before the approval is stored (ticket 06 needs it).
- [x] The buttons are off until the receipt was seen: a picture has loaded, was
      opened in a new tab, or 10 seconds are over; a PDF was opened in a new tab,
      then a 5 to 1 counter on the buttons (added by the owner, 26 Dec 2026).

**Elsewhere**
- [x] Both thank-you pages say "ክፍያዎ ተረጋግጧል። እናመሰግናለን።" · "Your payment is
      confirmed. Thank you." once it is approved, instead of "pending review".
- [x] Each course on the student page shows its payment state: Paid, Receipt to
      review, Receipt declined, Not paid, Waiting for scholarship. Past courses
      added by staff or imported show none. Everyone who may review payments can
      open the receipt from there.
- [x] The "Scholarship claims" box no longer says "waiting for review" once the
      receipt is approved.
- [x] Rule, database and browser tests (desktop and 360px).

## Notes
- Migration: `PaymentSubmission.statusBeforeApproval` (`StudentStatus?`).
- New: `src/lib/payment-rules.ts` (payment state and its words),
  `src/lib/payments.ts`, `src/app/(staff)/(signed-in)/payments/`; `href` in
  `permissions.ts`; a `paymentsActor` in `admin-actor.ts`; a short-lived signed
  download in `storage.ts`.
- Approve with a conditional update (`status: PENDING`), never read-then-write.
- `NOT_SUBMITTED` is also what staff-added history has: tell them apart by
  `choice` (`STAFF_SELECTED`, `IMPORTED_HISTORY`).
- The thank-you pages decide by "has any receipt" (`pathKindFromRegistration`,
  `existingThanksStatus`), and so does `claimPaymentLines`. Use the state of the
  registration instead.
