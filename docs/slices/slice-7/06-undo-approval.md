# 06: Undo an approval
Status: todo
Blocked by: 01
Type: AFK

## What it delivers
An Admin puts a receipt that was approved by mistake back in the review list.

## Acceptance
- [ ] "Undo approval" on an approved receipt, for Admin and Super Admin only.
      Assistants don't see it, and the server refuses them.
- [ ] Asks for a reason; without one nothing happens.
- [ ] The receipt is back in "To review", and the registration is no longer paid.
- [ ] The student's status goes back to what it was before the approval, unless
      someone changed it since. The popup says which of the two will happen.
- [ ] History keeps the approval and the undo, with both names and the reason.
- [ ] The student's thank-you and payment pages say "pending review" again.
- [ ] A second undo at the same moment changes nothing.
- [ ] Nothing extra when the student was already told that the payment is confirmed: no
      warning and no message (owner, 26 Dec 2026: the Admin handles it).
- [ ] Rule, database and browser tests (desktop and 360px).

## Notes
- Uses `PaymentSubmission.statusBeforeApproval` from ticket 01. "Changed since":
  the status isn't what the approval set, or History has a later status change.
