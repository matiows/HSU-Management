# 04: Thank-you, edit token, cancel
Status: done (https://github.com/matiows/HSU-Management/pull/10)
Blocked by: 02
Type: AFK

## What it delivers

Thank-you page with summary + support contacts + Edit response; token-gated
edit of basic info and term; cancel with confirm; audit entries for edits and
cancel; freeze edit when token expired (48h) or when payment is approved
(hook/guard ready for Track B even if Approve UI does not exist yet).

## Acceptance

- [x] Thank-you shows name, phone, email, term label, course name + support
      contacts + Edit response link (secret token in URL).
- [x] Valid token: edit basic info (same validation + duplicate checks,
      email stored lowercased); change term only among currently eligible
      open terms (starter course fixed); changing term re-snapshots fee /
      amountDue.
- [x] If token valid but current term no longer open: basic-info + cancel
      still work; term picker only lists still-eligible terms (or none).
- [x] Cancel: confirm dialog; deletes registration; if student has no other
      registrations and `source = NEW_FORM`, deletes student; token dead;
      cancelled message + contacts.
- [x] Expired or missing token / already cancelled: read-only message +
      contacts (no edit).
- [x] Guard: if registration payment is `APPROVED` (or equivalent “receipt
      approved” signal once Track B exists), edit behaves as expired even
      inside 48h.
- [x] Edits and cancel go through `auditedChange` (or equivalent) with a
      clear non-staff actor; appear on student change history when the
      student still exists.
- [x] Database tests for edit, term fee re-snapshot, cancel+student delete,
      expire, duplicate-on-edit; browser tests for thank-you summary, edit
      save, cancel confirm (Amharic or English).

## Notes

- Can ship in parallel with ticket 03 once 02 is done; wire the wizard
  redirect target to this page.
- Do not implement staff payment Approve here — only the freeze condition
  so Track B can flip status to `active` and lock edit later.
- Cancel that deletes the student should still leave an audit trail that
  staff can reason about (entity id / note as the audit helper allows).
