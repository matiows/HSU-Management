# 05: Thank-you, edit link, cancel
Status: todo
Blocked by: 03, 04
Type: AFK

## What it delivers

`/register/existing/thanks/[token]`: summary, status line, contacts, and the
48-hour edit link (term, course, scholarship tick, cancel), audited as
"Existing student form".

## Acceptance

- [ ] Thank-you: name, email, term, course, status line (receipt pending /
      scholarship received / both / "We'll check your scholarship"),
      contacts, Edit response.
- [ ] Edit valid until 48 hours after submit (and, once Slice 7 exists, until
      the receipt is approved); then read-only summary + contacts.
- [ ] Change term: only eligible open terms the student isn't registered in;
      fee and `amountExpected` re-snapshot; cards recomputed for the term.
- [ ] Change course: among the current cards; choice recalculated; a pending
      scholarship application moves to the new course; receipt stays.
- [ ] Tick "I already have a scholarship" (warning + popup) → flag raised,
      status as in 01. Untick with no receipt → receipt upload required to
      save; flag auto-resolved. Exclusive with an existing application.
- [ ] Not editable: feedback, scholarship answers, uploaded receipt.
- [ ] Cancel (confirm) deletes the registration with feedback, pending
      payment / file / scholarship rows, flags and the Storage object; never
      the student. Token stops; cancelled message + contacts.
- [ ] Every edit and cancel writes an audit row with actor "Existing student
      form" and shows in the student's change history.
- [ ] Database tests for each edit and cancel; browser test for one edit and
      one cancel (both languages).

## Notes

- Copy `getThankYouByToken`, `editNewFormByToken`, `cancelNewFormByToken`
  (`src/lib/new-student.ts`) and `thanks-panel.tsx`; share what can be shared.
