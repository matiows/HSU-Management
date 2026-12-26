# Slice 7: Payments

## Goal

Staff open Payment review, look at each receipt and approve or decline it.
Students who still have to pay get a personal link where they upload a receipt
without filling in the form again. Staff see who hasn't paid, who isn't
enrolled on HSU yet, and tell students with a ready message.

**Urgent:** registration for Spring 1 2027 is open since 26 Dec 2026, so
receipts already come in and staff can't see them on the site yet.

## Decisions

`docs/decisions.md` → **Payments, Slice 7** (all of the grill and the approved
message texts), **Payment**, and the two "Status after pay" rules near the top.

## Set in this spec (approved together with it)

1. **One receipt at a time.** While a receipt waits for review, the payment page
   says so and takes no second one.
2. **Messages can be edited** before staff copy or email them. They start in
   Amharic; a switch gives the English text.
3. **Told or not told.** Copying a message or opening it in the email app is
   remembered with the date and who did it, so two people don't message the same
   student. Rows show "Not told yet" or "Message: 3 Jan". The site can't know
   whether it was really sent.
4. **Enrolled ends the edit link.** Once a student is ticked as enrolled on HSU,
   they can't change the term or course, or cancel, by themselves. Otherwise
   HSU and the site would no longer match. (Approving already ends it.)
5. **Cancelling by staff:**
   - by whoever reviews payments (Assistant, Admin, Super Admin);
   - not while a receipt waits for review, and not after an approval;
   - the popup says so when declined receipts are deleted with it;
   - the student's own record stays, so the reason can be read there. (When a
     new student cancels by themselves, their record goes too.) They register
     again through the Existing form;
   - fake or test entries: an Admin or Super Admin can delete the student too,
     with a tick in the same popup (owner, 26 Dec 2026).
6. **"Not paid" holds** students whose receipt was declined and students who
   were sent a payment link. Scholarship applicants aren't in it: they wait for
   Slice 8.
7. **"Not enrolled" leaves out** past courses added by staff or imported.
8. **Teachers** see the payment state of a registration, never the receipts.
9. **Receipts from before ticket 07** get their fingerprint once, by a script on
   the live site. It reads the files and fills one new column.

## Done when

- An Assistant opens Payment review, sees waiting receipts oldest first, opens
  one, and approves it. The student becomes Active, and their thank-you page
  says the payment is confirmed.
- "Approve & next" and "Decline & next" go through the whole list.
- After a decline the student opens their link, reads that the receipt wasn't
  accepted and uploads a new receipt, also after registration has closed. Staff see both receipts.
- An Admin sends a payment link from the "Scholarship claims" box.
- "Not paid" lists who still has to pay, and staff can cancel one with a reason.
- A Teacher opens "HSU enrollment", ticks several students and they leave the "Not
  enrolled" list, paid or not. A message for each is ready.
- An Admin undoes a wrong approval.
- Uploading the same file twice warns the reviewer.

## Out of scope

- Reviewing scholarship applications, granting scholarships (Slice 8). Until
  then a real scholarship claim stays on hold.
- Partial amounts, remainder links, reading receipts automatically (after V1).
- Sending messages by the site: email (parked), Telegram (Slice 10).
- Enrolling on HSU itself.

## Tickets

| # | Ticket | Blocked by | Type |
|---|--------|------------|------|
| 01 | [See and approve receipts](01-see-and-approve-receipts.md) | none | AFK |
| 02 | [Payment page for students](02-payment-page.md) | 01 | AFK |
| 03 | [Decline, and tell the student](03-decline-and-tell.md) | 02 | AFK |
| 04 | [Enrolled on HSU](04-enrolled-on-hsu.md) | 01, 03 | AFK |
| 05 | [Not paid, and cancelling](05-not-paid-and-cancel.md) | 03, 04 | AFK |
| 06 | [Undo an approval](06-undo-approval.md) | 01 | AFK |
| 07 | [Reused receipts](07-reused-receipts.md) | 01 | AFK |
| 08 | [Change course or term](08-change-course-or-term.md) | 04, 05 | AFK |

## Order and release

01 → 02 → 03 → 04 → 05 → 06 → 07 → 08 on one branch, `slice-7-payments`, merged once
at the end when the owner says so (owner, 26 Dec 2026: the whole slice first; no
receipt had come in yet). Until then the live site is checked for new
registrations after each ticket; ticket 01 can be released early if receipts come
in. Every migration only adds, and goes to production as its ticket passes. After the
release, open one real receipt on the live site: production Storage was never checked.

## Status

Approved by the owner 26 Dec 2026, with the choices above and the new student
sentences in tickets 01, 02 and 03. Ticket 01 done and reviewed
([PR #19](https://github.com/matiows/HSU-Management/pull/19), open until the slice
is finished), and tickets 02 to 08 too. The slice waits for the owner's
word to merge.
