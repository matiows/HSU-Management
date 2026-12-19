# Slice 6: Existing student form

## Goal

A returning student opens `/register/existing` (Amharic default, English
toggle), finds themselves by name, email or phone, optionally rates their
previous course, picks the term and one of the course cards the site offers
from their history, then pays, applies for a scholarship, or says they
already have one from St. Philip College. They see a thank-you summary and
can edit or cancel through a secret link for 48 hours. Staff see the new
registration in the student directory with its course choice, the feedback on
the previous course row, and an "I already have a scholarship" flag that
Admins resolve.

## Decisions

All owner decisions are in `docs/decisions.md` under **Existing student form
(Slice 6)**, plus the updated lines in **Student forms** (course choice rules,
the scholarship tick, search), **Scholarships** (V1 grants are full only;
carry-over and continue-after-fail rules recorded for Slice 8), the Existing
status-after-approve rule (for Slice 7), the role list (flag resolve
Admin+), and **Parked (after V1)** (retake any course, feedback list, partial
grants).

## Done when

- Search with 3+ characters (name / email) or a full phone number lists at
  most 10 students with name + email; nothing found shows the not-found
  message, the New-form link and contacts; 30 searches in 10 minutes from one
  device shows the "too many searches" message.
- Picking a student who is already registered in every open term, who
  finished all courses, or whose courses aren't running shows the right
  message + contacts straight away.
- A student with a previous course sees the optional feedback step (1–5 +
  comment, Skip); a student with no history goes straight to the course step
  with the starter course.
- (Next / again now go by the furthest course in catalog order, not the
  latest term: `docs/slices/ui-pass/13-next-course-by-course-order.md`.)
- Course cards follow the rules: next course; the latest course again when
  Failed / Not set; earlier fails never passed since; only courses running
  in the chosen term; neutral wording; the right `choice` is recorded.
- Payment works as on the New form (receipt required for pay-only). "I
  already have a scholarship" shows its warning, asks for confirmation, is
  exclusive with "consider me", makes the receipt optional and raises a flag.
- Thank-you shows the summary + status line; the edit link changes term,
  course or the tick (receipt required when unticking without one) and
  cancels; edits are audited as "Existing student form".
- Staff see the feedback on the previous course row and the scholarship flag
  on the student page; Admin+ resolve it.
- Rule, database and browser tests (both languages, desktop + 360px) cover
  the flows.

## Out of scope

- Applying scholarship grants on the form, carry-over, fee breakdown
  (Slice 8; V1 grants are full only)
- Staff payment queue, Approve → `active`, decline / re-upload (Slice 7)
- Standalone `/scholarship` form (Slice 8)
- Editing contact details on the form; staff feedback list; retaking a
  passed course (after V1)
- Telegram (Slice 10)

## Tickets

| #  | Ticket | Blocked by | Type |
|----|--------|------------|------|
| 01 | Existing-form rules (search, latest, cards, tick) | none | AFK |
| 02 | Find yourself: search, rate limit, block screens | 01 | AFK |
| 03 | Submit creates the registration (all paths) | 01 | AFK |
| 04 | Wizard UI: feedback, term + cards + payment, scholarship | 02, 03 | AFK |
| 05 | Thank-you, edit link, cancel | 03, 04 | AFK |
| 06 | Staff side: feedback on history, scholarship flag | 03 | AFK |

Build order: 01 → 02 and 03 (parallel) → 04 → 05; 06 any time after 03.
Branch: `slice-6-existing-form`. Production migration
`existing_form_search_limit` (search limit table) is applied at slice close,
after the PR is ready and with the owner's yes, before merge; the owner adds
`SEARCH_LIMIT_SECRET` in Vercel at the same time (owner, 18 Dec 2026).
