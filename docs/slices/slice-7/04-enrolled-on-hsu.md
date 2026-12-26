# 04: Enrolled on HSU
Status: todo
Blocked by: 01, 03
Type: AFK

## What it delivers
A page where teachers see who still has to be enrolled on HSU, paid or not, tick
them off, and tell them.

## Acceptance
**Page "HSU enrollment"** (in the menu for all staff; owner, 26 Dec 2026: its own page
instead of a filter in the Student directory)
- [ ] Opens on the running term until its halfway day, and from then on the next term
      (owner, 26 Dec 2026: the term registration is for). Between two terms: the next
      one. Any term can be picked. Tabs "Not enrolled" with the count, and "Enrolled".
- [ ] When students still wait in the term right before the one the page opens on, a line at
      the top says so ("2 students are still waiting in Spring 1") and opens that term.
      Never for a term further back (owner, 26 Dec 2026).
- [ ] "Not enrolled": every registration made through a student form that isn't ticked
      yet, oldest first, with course, payment state, phone, email, and "New to HSU"
      where they need an account there first. Past courses added by staff or imported aren't
      in it, nor courses that already have a pass or fail.
- [ ] Teacher, Admin and Super Admin tick several students and press "Mark as
      enrolled"; those leave the list. "Enrolled" offers "Mark as not enrolled".
      All or none are saved.
- [ ] The student page shows the tick on each course, with who set it and when,
      and the same people can change it there.
- [ ] Assistants see all of this but can't change it.
- [ ] Payment makes no difference: an unpaid student can be ticked.
- [ ] Once ticked, the student's edit link is read-only (can't change or cancel),
      with the support contacts. Unticking within the 48 hours opens it again.
- [ ] Every change is in the student's change history.

**Telling the student** (owner, 26 Dec 2026)
- [ ] After ticking, message 5 is ready to edit, copy or open in the email app, as in
      ticket 03. After ticking several, each waits in "Enrolled" with "Not told yet".
- [ ] A student who is new to HSU gets the longer message, about HSU's own email with
      their username and the link to create a password. New to HSU: they came from the
      New form and this is their first course. Not the 117 loaded from Populi, who have
      an account, although their registration also says "New student".
- [ ] The sentence with the start date is left out once the term has started.
- [ ] Rule, database and browser tests (desktop and 360px).

## Notes
- Migration: `Registration.enrolledOnHsuAt`, `enrolledOnHsuById`.
- The halfway day comes from the term rules (automatic opening uses it too), not from
  whether a term is open: an Admin can open or close terms at other times.
- Role check like results (`resultsStatusActor`); the edit link rule is
  `isEditTokenActive`, used by both forms.
- Copy the batch list (`batch-results.tsx`) and the tabs of Payment review.
- Message texts: `docs/decisions.md`, message 5, both versions approved.
