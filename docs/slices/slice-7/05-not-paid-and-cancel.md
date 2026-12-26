# 05: Not paid, and cancelling
Status: todo
Blocked by: 03, 04
Type: AFK

## What it delivers
A list of students who still have to pay. Staff remind them or cancel the
registration.

## Acceptance
**Tab "Not paid"** (Payment review)
- [ ] Holds registrations whose receipt was declined and those that were sent a
      payment link, oldest first, with how long they have waited, "Enrolled on
      HSU" where ticked, and the last message ("Not told yet" or its date).
- [ ] Uploading a receipt or an approval takes a student off the list.
- [ ] Someone whose course has a pass or fail stays in it until they pay. The row shows
      that the course is finished, and there is no "Cancel registration".
- [ ] "Send payment link" gives message 3 (not paid yet), or message 2 after a
      decline (with the reason only if it is a ready one, as in ticket 03).

**Cancel registration** (here and on the student page; Assistant, Admin, Super
Admin)
- [ ] Asks for a reason; without one nothing happens.
- [ ] Enrolled on HSU: the popup also says "This student is enrolled on HSU.
      Remove them there too."
- [ ] With declined receipts: "Their 2 declined receipts are deleted too."
- [ ] Refused, with the reason why: a receipt is waiting for review, the payment
      was approved, or the course has a pass or fail.
- [ ] Removes the registration with its receipts, messages, flags and scholarship
      application. The student's record stays, unless the tick below is used.
      Their change history shows who cancelled what, when and why.
- [ ] Admin and Super Admin also get a tick, off at first: "Also delete this
      student (fake or test entry)". Only offered when the student came from the
      New form, has no other course and never had a payment approved. The server
      checks the same again when it deletes. Assistants never see it.
- [ ] After such a delete the student is gone from the directory, and the audit
      history still holds who, when, why and which student.
- [ ] Afterwards the course no longer counts as taken: the Existing form offers it
      again (with nothing else on file: every course, also for someone who came through
      the New form; owner, 26 Dec 2026), and the payment link says it is no longer valid.
- [ ] A receipt sent at the same moment isn't lost: the cancel is refused.
- [ ] After cancelling, message 6 is ready to edit, copy or open in the email app, without
      the reason. Not after "Also delete this student".
- [ ] Rule, database and browser tests (desktop and 360px).

## Notes
- No new columns. Reuse `deleteRegistrationRows` and `removeStoredObjects`
  (files go after the database change, as in the student cancels).
- Unlike `cancelNewFormByToken`, the student stays unless an Admin ticked "Also
  delete this student".
- No page shows the audit entry of a deleted student; it is only in the database.
