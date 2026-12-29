# Slice 8: Scholarships

## Goal

Admins open Scholarship review, read each application and approve or decline it.
They can also give a scholarship directly, end one, or undo one given by mistake.
A student who has a scholarship gets the next course covered as soon as they
register. Staff tell students with a ready message.

## Decisions

`docs/decisions.md` → **Scholarships, Slice 8** (all of the grill and the approved
message texts) and **Scholarships**. Two rules matter everywhere:

- **V1 scholarships cover the whole fee.** Nothing is ever partly covered.
- **Student pages never show that a scholarship exists** or changed. There is no
  sign-in, so the pages would tell anyone who picks that student's name. Only a
  message sent by staff says it.

## Set in this spec (approved together with it)

1. **Covered counts as paid.** The amount due becomes 0, staff see "Covered by
   scholarship" (not "Paid"), and the student becomes Active unless Graduated, as
   when a receipt is approved.
2. **Claims are in the review list too.** Today "I already have a scholarship" only
   shows on that student's own page, so nobody is told that one is waiting. "To
   review" lists applications and open claims together, oldest first.
3. **One scholarship at a time.** A student has a running scholarship or not. It
   moves along from course to course; ending it ends all of it. A new one can be
   given later.
4. **Which course an Admin can pick:** one the student is registered for and
   hasn't paid, or, before they register, the course they would take next. A paid
   course can't be covered afterwards.
5. **Scholarship and a receipt together:** when a student who has a scholarship
   also sends a receipt, with or without the tick, nothing is covered by itself.
   Whoever opens the receipt sees "This student has a scholarship. Ask an Admin
   before approving." and the Admin decides.
6. **A receipt that isn't needed** (the course got covered) leaves "To review" in
   Payment review. Its page says "Covered by a scholarship. Give the money back
   outside the site." and it can't be approved or declined.
7. **After a decline without a receipt** the student joins "Not paid", and their
   thank-you page says the payment is missing, with the link, instead of "Your
   scholarship application was received." (the same as for a claim that wasn't
   found). After an approval the page doesn't change.
8. **Edit link:** a decision by an Admin ends it, like an approved receipt. When
   the course was covered by itself, the link keeps working for its 48 hours
   (otherwise it would show that a scholarship was found), and every change is
   checked again.
9. **Cancelling a covered registration** is allowed for staff and, within the 48
   hours, for the student. The scholarship stays and can cover the course when
   they register again.
10. **Ending and undoing** ask for a reason, kept in History, like "Undo approval".
11. **Answers are private.** Only Admins and Super Admins read the answers and the
    notes. They are never copied into History. All staff see whether a student has a
    scholarship and which courses it covered.
12. **The empty page `/scholarship`** ("not open yet") is removed, because the
    separate form comes after V1.

## Done when

- An Admin sees applications and claims in one list, opens an application, reads
  the answers and approves it. The course is covered and the student Active.
- After a decline the student gets a payment link, or, if they already sent a
  receipt, that receipt is reviewed as the payment.
- An Admin gives a scholarship from a claim and from a student's page.
- A student with a scholarship registers for the next course, ticks "I already have
  a scholarship", and the course is covered at once. Their thank-you page reads the
  same as for someone without one.
- A repeated course is never covered by itself; the Admin sees why and decides.
- An Admin ends a scholarship (courses already covered stay covered) and undoes one
  given by mistake, at any time.
- Every student who was approved, declined or covered shows "Not told yet" until
  staff copy or open the message.

## Out of scope

- The separate scholarship form and links to it, partial scholarships (after V1).
- Archive: an application is approved or declined.
- Giving money back: outside the site, which only reminds staff.
- Sending messages by the site (Slice 10).

## Tickets

| # | Ticket | Blocked by | Type |
|---|--------|------------|------|
| 01 | [See applications and approve](01-see-and-approve-applications.md) | Slice 7 | AFK |
| 02 | [Decline an application](02-decline-applications.md) | 01 | AFK |
| 03 | [Give a scholarship directly](03-give-directly.md) | 01 | AFK |
| 04 | [Next course covered by itself](04-next-course-covered.md) | 03 | AFK |
| 05 | [End and undo](05-end-and-undo.md) | 04 | AFK |

## Order and release

Starts after Slice 7 is finished, because it uses the payment page, the message box
and the "Not told yet" marks. 01 → 02 → 03 → 04 → 05 on one branch,
`slice-8-scholarships`, merged at the end when the owner says so. Every migration
only adds.

## From building Slice 7

**Decided by the owner, 29 Dec 2026:** when staff change the course or term of a covered registration
(Slice 7 ticket 08), it stays covered, whoever makes the change, also when the new course is a repeat.
Built in ticket 01. A student who changes the course on their own edit link still follows ticket 04.

For whoever builds it:

- **Undo an approval:** any new way of setting a student's status goes into `statusPlan`
  (`undo-approval.ts`), or an undo doesn't see it.
- **"Not paid":** a declined application that asks for payment adds its history action to
  `LINK_SENT` (`not-paid.ts`) and its message to `ASKED_TO_PAY` (`student-message-rules.ts`).
- **Another course or term:** a new table that repeats a registration's course or term is updated in
  `moveRegistrationRows`; one that belongs to a registration is deleted in `deleteRegistrationRows`.

## Status

Approved by the owner 26 Dec 2026, with the choices above. Slice 7 is live, nothing
is open any more. Tickets 01 and 02 are done, 03 is next.
