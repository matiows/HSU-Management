# 02: Decline an application
Status: todo
Blocked by: 01
Type: AFK

## What it delivers
An Admin declines an application, and the student is asked to pay, unless they
already did.

## Acceptance
- [ ] "Decline" asks "Decline this application?" and says what happens next: the
      student is asked to pay, or their receipt is reviewed as the payment.
- [ ] No receipt: the registration waits for payment, has its payment link, and is
      in "Not paid" (Payment review). Message 2 is ready, with amount and link.
- [ ] Receipt waiting: it stays in "To review" as the payment. Message 3 is ready.
- [ ] Receipt already approved: the registration stays paid. Staff see "Already
      paid: nothing to ask for." and message 3.
- [ ] Receipt declined before: like no receipt (message 2).
- [ ] The thank-you page says the payment is missing, with the link to the payment
      page, instead of "Your scholarship application was received."
- [ ] The student's status doesn't change. History says who declined it.
- [ ] "Reviewed" shows Declined, who, when, and "Not told yet" or the date.
- [ ] A declined application has "Back to review" for Admins, as a declined receipt has (owner,
      29 Dec 2026): it waits in "To review" again, and the payment and the thank-you page read as
      before the decline. Also when the student sent a receipt since: the page shows it, it stays in
      Payment review, and approving says to give the money back. When the student was already told of
      the decline, the page says so and when.
- [ ] Two Admins at the same moment, or one approving while the other declines: one
      decision counts and the other reads who decided.
- [ ] A student cancelling at the same moment: nothing is left behind.
- [ ] Rule, database and browser tests (desktop and 360px).

## Notes
- Which of the two messages: decided by the payment state, in a pure rule.
- Reuse the payment link of Payments ticket 02 (`Registration.paymentToken`); a
  registration has only one.
- `thanksLines` looks at `wantsScholarship` alone; it needs the application's state.
- No migration.
