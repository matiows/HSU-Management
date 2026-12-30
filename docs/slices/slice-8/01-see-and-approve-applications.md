# 01: See applications and approve
Status: done (branch `slice-8-scholarships`, commits 0893b96 to c58f9b9; migration `scholarship_covers_registration` on local and production since 29 Dec 2026)
Blocked by: Slice 7
Type: AFK

## What it delivers
The Scholarship review page: Admins see who is waiting, read an application and
approve it. The course is covered.

## Acceptance
**Who**
- [x] "Scholarship review" is in the menu for Admin and Super Admin. A Teacher or
      an Assistant doesn't see it, and a direct visit is refused on the server.

**List**
- [x] Tab "To review": applications and open "I already have a scholarship" claims
      together, oldest first, with student, term, course, how long it has waited and
      which of the two it is. The tab shows the count.
- [x] An application opens its page; a claim opens the claims box on the student's
      page.
- [x] Tab "Reviewed": applications, newest first, with who decided and when.

**One application**
- [x] Shows the answers with their questions in English, the student with contact
      details, term, course, fee, and the student's courses with results.
- [x] A student who also sent a receipt: "This student already sent a receipt", its
      payment state and a link to it.
- [x] A student who already has a scholarship: a warning that says so.

**Approve**
- [x] The course is covered: amount due 0, "Covered by scholarship" everywhere staff
      see the payment state, the student Active unless Graduated. All of it or
      nothing, with one entry in History that says who approved it.
- [x] With a receipt, the page says after approving that the money must be given back
      outside the site. The receipt leaves "To review" in Payment review and can't be
      approved or declined any more, also from a page that was already open.
- [x] Two Admins at the same moment: one decision counts; the other reads who
      decided. A receipt approved at the same moment: whichever comes first counts,
      never both.
- [x] The student's edit link ends. Their thank-you page keeps the same sentences as
      before; it never says "Your payment is confirmed" for a scholarship.
- [x] Message 1 is ready to edit, copy or open in the email app. "Reviewed" shows
      "Not told yet" or the date and who.

**Change course or term** (Slice 7 ticket 08)
- [x] A covered course stays covered with amount due 0 when any staff member changes its
      course or term, also to a course the student already took. The scholarship shows the
      new course.

**Elsewhere**
- [x] `/scholarship` is gone (page not found, with the contacts).
- [x] Rule, database and browser tests (desktop and 360px).

## Notes
- Migration, on `ScholarshipGrant`: `registrationId` (`String? @unique`, the
  registration it covers; emptied when that is deleted), `carriedFromId`, `note`,
  `paymentStatusBefore`, `studentStatusBefore`. Tickets 03 to 05 use them.
- New: `src/lib/scholarship-review-rules.ts`, `src/lib/scholarships.ts`,
  `src/app/(staff)/(signed-in)/scholarships/`; `href` in `permissions.ts`. Copy
  Payment review: `TabbedHeader`, `Pager`, `ReceiptList`, message box.
- `ScholarshipGrant.courseId` follows a course change: update it in
  `moveRegistrationRows` (`registration-submit.ts`).
- One function covers a registration (`coverRegistration`). Tickets 03 and 04 call
  it too. It takes `lockRegistration`, then the student row, like `approveReceipt`.
- Trap: `STATE_OF` in `payment-rules.ts` maps `COVERED_BY_SCHOLARSHIP` to "Paid",
  so `thanksLines` would say "Your payment is confirmed". It needs its own state.
- Trap: "To review" in Payment review goes by the receipt's status only, and so does
  `approveReceipt`. Both must also look at the registration.
- Trap: `isEditTokenActive` knows only `APPROVED`.
- `ScholarshipStatus.ARCHIVED` stays in the database, unused.
