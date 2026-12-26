# 06: Undo an approval
Status: done (branch `slice-7-payments`, commits 4a94b80 to 2bf1a92; not reviewed yet; no migration)
Blocked by: 01
Type: AFK

## What it delivers
An Admin puts a receipt that was approved by mistake back in the review list.

## Acceptance
- [x] "Undo approval" on an approved receipt, for Admin and Super Admin only.
      Assistants don't see it, and the server refuses them.
- [x] Asks for a reason; without one nothing happens.
- [x] The receipt is back in "To review", and the registration is no longer paid.
- [x] The student's status goes back to what it was before the approval, unless
      someone changed it since. The popup says which of the two will happen.
- [x] History keeps the approval and the undo, with both names and the reason.
- [x] The student's thank-you and payment pages say "pending review" again.
- [x] A second undo at the same moment changes nothing.
- [x] Nothing extra when the student was already told that the payment is confirmed: no
      warning and no message (owner, 26 Dec 2026: the Admin handles it).
- [x] Rule, database and browser tests (desktop and 360px).

## Notes
- Uses `PaymentSubmission.statusBeforeApproval` from ticket 01. "Changed since":
  the status isn't what the approval set, or History has a later status change.
- "Changed since" also means another payment of the same student approved since. The rule is
  `statusAfterUndo` (`undo-rules.ts`), read from the history by `statusPlan`
  (`undo-approval.ts`); Slice 8 ticket 05 shares it and adds scholarships there.
