# 05: Thank-you, edit link, cancel
Status: done (branch slice-6-existing-form, commit SHA_PENDING)
Blocked by: 03, 04
Type: AFK

## What it delivers

`/register/existing/thanks/[token]`: summary, status line, contacts, and the
48-hour edit link (term, course, scholarship tick, cancel), audited as
"Existing student form".

## Acceptance

- [x] Thank-you: name, email, term, course, status line (receipt pending /
      scholarship received / both / "We'll check your scholarship"),
      contacts, Edit response.
- [x] Edit valid until 48 hours after submit (and, once Slice 7 exists, until
      the receipt is approved); then read-only summary + contacts.
- [x] Change term: only eligible open terms the student isn't registered in;
      fee and `amountExpected` re-snapshot; cards recomputed for the term.
- [x] Change course: among the current cards; choice recalculated; a pending
      scholarship application moves to the new course; receipt stays.
- [x] Tick "I already have a scholarship" (warning + popup) → flag raised,
      status as in 01. Untick with no receipt → receipt upload required to
      save; flag auto-resolved. Exclusive with an existing application.
- [x] Not editable: feedback, scholarship answers, uploaded receipt.
- [x] Cancel (confirm) deletes the registration with feedback, pending
      payment / file / scholarship rows, flags and the Storage object; never
      the student. Token stops; cancelled message + contacts.
- [x] Every edit and cancel writes an audit row with actor "Existing student
      form" and shows in the student's change history.
- [x] Database tests for each edit and cancel; browser test for one edit and
      one cancel (both languages).

## Notes

- Copy `getThankYouByToken`, `editNewFormByToken`, `cancelNewFormByToken`
  (`src/lib/new-student.ts`) and `thanks-panel.tsx`; share what can be shared.
- Built: `src/lib/existing-student-edit.ts` (`getExistingThankYouByToken`,
  `editExistingFormByToken`, `cancelExistingFormByToken`); page
  `register/existing/thanks/[token]` with `existing-thanks-panel.tsx` and
  `actions.ts`; course cards shared as `register/existing/course-cards.tsx`.
- Rules: `existingThanksStatus` (status lines), `parseExistingEdit` (tick on
  the edit link: exclusive with an application; a receipt only to untick
  without one; flag raise / resolve).
- Owner (18 Dec 2026): tick + receipt shows both lines; once the term has
  closed the link is read-only (no edits, no cancel).
- Edit choices are computed as if this registration didn't exist (history
  without it), so the current term and its cards stay offered. An edit that
  changes nothing writes no audit row. Unticking resolves the open flag
  (`resolvedById` null, note "Unticked by the student on the Existing student
  form."); ticking again raises a new one.
- Audit `before` carries `studentId`; `listStudentChangeHistory` also matches
  Registration rows by `before.studentId`, so a cancel stays in the student's
  change history after the registration is gone.
- Tests: `tests/db/existing-student-edit-cancel.test.ts`,
  `e2e/existing-form-thanks.spec.ts`, rule tests. Receipt fixtures moved to
  `tests/db/existing-helpers.ts`.
- Flaky-test fixes found in the full run: the "finished all courses" browser
  test moved to `e2e/existing-form-finished.global.spec.ts` (needs the last
  catalog course; serial, desktop + 360px); `student-directory.spec.ts`
  picks the Result filter by `name` (a parallel test's course is called
  "Result …").
