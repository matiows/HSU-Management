# 02: Submit creates student + registration
Status: done (https://github.com/matiows/HSU-Management/pull/10)
Blocked by: 01
Type: AFK

## What it delivers

Server-side New-form submit: validate payload, reject duplicates and ineligible
terms, create `Student` + `Registration` (+ edit token fields) in one
transaction, return enough data for thank-you. Closed/ineligible path returns
a structured “registration unavailable” result. Migration for the edit token
on the registration if needed.

## Acceptance

- [x] Prisma migration adds registration edit-token fields (secret + expiry;
      names as implemented) used by ticket 04.
- [x] Successful submit creates Student with `source = NEW_FORM`, status
      `PROSPECTIVE`, lowercased email, required name/phone rules enforced.
- [x] Registration: `choice = NEW_STUDENT`, starter `termCourse` on the chosen
      eligible term, fee snapshot, `paymentStatus = NOT_SUBMITTED`,
      wantsScholarship/claimsSponsorship false; edit token set, expiry = now +
      48 hours.
- [x] Rejects when no eligible term, term not eligible, starter course missing,
      validation fail, or primary phone/email matches an existing student
      (same message contract the UI will use for Existing form + contacts).
- [x] One transaction; concurrent duplicate contact cannot create two students.
- [x] Initial create is **not** an audit row (student submission).
- [x] Database tests cover success, duplicate phone, duplicate email
      (different case), ineligible term, and fee snapshot.
- [x] No browser wizard required yet (ticket 03); a minimal server entry point
      or test-only caller is enough.

## Notes

- Wire through existing patterns (`auditedChange` only for later token edits).
- Support contacts come from settings (Slice 2); return them with error
  payloads so the UI can render them.
- Thank-you URL shape can be stubbed here and finished in 04.
