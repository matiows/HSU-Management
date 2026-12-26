-- The student's status just before staff approved this receipt, so an undo can put it back (Slice 7).
-- Additive: empty for every receipt that isn't approved yet, and the code that is live ignores it.
ALTER TABLE "PaymentSubmission" ADD COLUMN "statusBeforeApproval" "StudentStatus";
