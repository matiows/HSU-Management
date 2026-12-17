# Slice 5: New student form (Track A)

## Goal

A new student can register for an open term on `/register/new` (Amharic
default, English toggle): enter basic info, confirm the starter course and
term, submit, see a thank-you summary, and optionally edit or cancel via a
secret link for a limited time. Staff see the new prospective student and
registration in the student directory.

## Decisions

All owner decisions for Track A are in `docs/decisions.md` under **Student
forms** (build split + **New student form — Track A**). Status→`active` on
receipt approve is recorded there for Track B / Slice 7. Build split handoff:
`docs/slices/slice-5/build-split.md`.

## Done when

- With at least one open term that includes the starter course, a new student
  can complete basic info → course/term → submit and appear in the directory
  as `prospective` / `NEW_FORM` with a `NEW_STUDENT` registration and fee
  snapshot.
- Duplicate primary phone or email (case-insensitive email, digit phone)
  blocks on blur and on submit; Existing-form link + support contacts shown.
- No eligible open term → closed-style message + support contacts.
- Thank-you shows summary + contacts + Edit response; token edit can change
  basic info, change term (eligible open terms only), or cancel (with
  confirm); edits/cancel are audited.
- After 48 hours (or later: receipt approved), edit is read-only + contacts.
- Amharic and English both work; wording is real i18n copy (owner may tweak
  later in testing).
- Rule, database, and browser tests cover the flows (both languages where
  relevant for the form).

## Out of scope

- Payment, banks, receipt upload, Storage → Track B
  (`docs/slices/slice-5/track-b-spec.md`, tickets 05–08)
- Scholarship tick, questions, applications → Track B
- Existing student form (Slice 6)
- Staff payment / scholarship queues (Slices 7–8)
- Telegram (Slice 10)
- Saving half-finished forms (parked)
- Auto status→`active` (wired when receipt Approve exists)

## Tickets

| #  | Ticket                              | Blocked by | Type |
|----|-------------------------------------|------------|------|
| 01 | New-form eligibility and match rules | none      | AFK  |
| 02 | Submit creates student + registration | 01       | AFK  |
| 03 | New-form wizard UI                  | 02         | AFK  |
| 04 | Thank-you, edit token, cancel       | 02         | AFK  |

Track B tickets 05–08: see `docs/slices/slice-5/track-b-spec.md`.
