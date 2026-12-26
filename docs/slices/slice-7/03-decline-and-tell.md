# 03: Decline, and tell the student
Status: done (branch slice-7-payments, commits da4ba17 to eebd8a4; migration `decline_and_student_messages` is on the local database, production follows after the review)
Blocked by: 02
Type: AFK

## What it delivers
Staff decline a bad receipt with a reason, the student uploads a new one through
their link, and staff tell students about both answers. The student's pages never
show the reason (owner, 26 Dec 2026).

## Acceptance
- [x] Decline and "Decline & next" ask for a reason: one of the four ready ones,
      or staff's own words, in a box marked "Only staff see this". Without a reason
      nothing is saved.
- [x] Like Approve, both are off until the receipt was seen (`ReceiptGate`,
      ticket 01).
- [x] The registration then waits for payment. The student's status doesn't
      change. "Reviewed" shows the declined receipt with its reason.
- [x] The payment page says above the upload: "የላኩት ደረሰኝ ተቀባይነት አላገኘም።" ·
      "The receipt you sent wasn't accepted." The thank-you page says the same, with
      the link to the payment page. No reason on either, ready or own words, and none
      in the data sent to the browser. A test looks for it.
- [x] The thank-you page keeps "Your scholarship application was received." for a
      student who also applied.
- [x] The receipt page tells staff when a scholarship is still open: "Scholarship:
      applied, not decided yet" or "Scholarship: says they have one, not checked yet".
      Nothing for other students.
- [x] The new receipt is reviewed like the first; beside it staff see the earlier one,
      its reason and date.
- [x] Message 2 has the reason only when it is a ready one, in the message's language.
      With staff's own words it leaves out "ምክንያት፦ {reason}" · "Reason: {reason}", and
      the words appear nowhere in the message box.
- [x] After Approve or Decline staff get message 1 or 2, ready to edit, copy or
      open in the email app. After "& next" it waits in "Reviewed".
- [x] Copying a message or opening the email app is remembered: rows in
      "Reviewed" show "Not told yet" or "Message: 3 Jan" with who did it.
- [x] Declining a receipt someone else has just reviewed says so and changes
      nothing.
- [x] A receipt declined by mistake has "Back to review", for everyone who reviews
      payments, until the student sends a new receipt. It waits in "To review" again,
      the student's pages say "pending review" again, and History keeps both. If the
      student was already told, the page says so, with the date.
- [x] "Back to review" at the same moment as a new receipt from the student: one of
      the two counts, never two waiting receipts.
- [x] While the edit link still works after a decline, changing the term or
      course doesn't make the declined receipt count as waiting again.
- [x] Rule, database and browser tests (both languages, desktop and 360px).

## Notes
- Migration: `PaymentSubmission.reviewReason` (key of a ready reason; own words
  stay in `reviewMessage`), and a table `StudentMessage` (registration, receipt
  if any, which message, staff, time).
- Everything that deletes a registration must delete its `StudentMessage` rows
  too, including both student cancels (`deleteRegistrationRows`).
- Trap: `parseExistingEdit` treats any receipt as a paid one (`hasReceipt`);
  count only waiting or approved receipts.
- The four ready reasons and message texts are in `docs/decisions.md`.
