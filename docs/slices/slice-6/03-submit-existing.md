# 03: Submit creates the registration (all paths)
Status: todo
Blocked by: 01
Type: AFK

## What it delivers

Server-side Existing-form submit in `src/lib/existing-student.ts`: re-checks
everything, creates the registration with the right choice and fee, saves
feedback, handles receipt / scholarship application / "I already have a
scholarship" flag in one transaction, and returns the thank-you token.

## Acceptance

- [ ] Re-validates on the server: student exists, term open and not already
      registered, chosen course is one of that term's cards (01), payment
      rules (01), scholarship answers (`parseScholarshipAnswers`), feedback.
- [ ] Registration: `choice` from the card, `termCourse` for term + course,
      `feeAmount` = `amountDue` = term fee, `scholarshipPercent` 0, edit
      token + 48h expiry. Student status unchanged.
- [ ] Feedback saved in `feedbackAnswers` as `{ aboutRegistrationId, rating,
      comment }` (the latest registration); omitted when empty.
- [ ] Pay only → `PENDING_REVIEW` + `PaymentSubmission` + `StoredFile`
      (promote temp receipt, HEIC → JPEG). Consider me → as New form
      (`AWAITING_SCHOLARSHIP` or `PENDING_REVIEW`, `ScholarshipApplication`
      for the chosen course). Tick → `claimsSponsorship`,
      `AWAITING_SCHOLARSHIP` without receipt / `PENDING_REVIEW` with one,
      plus an unresolved `SPONSORSHIP_CLAIM_MISMATCH` flag.
- [ ] Tick + consider me together is rejected.
- [ ] Concurrent double submit for the same term creates one registration
      (unique student + term) and returns the "already registered" result.
- [ ] Initial submit is a student submission, not an audit row.
- [ ] Database tests for every path above, including `NEW_STUDENT` for a
      student with no history, `CONTINUE_AFTER_FAIL`, earlier-fail `RETAKE`.

## Notes

- Copy the structure of `submitNewStudentForm` (`src/lib/new-student.ts`);
  extract shared payment / receipt / scholarship-row helpers instead of
  duplicating them.
- Storage helpers: `src/lib/storage.ts`, file names `src/lib/file-rules.ts`.
