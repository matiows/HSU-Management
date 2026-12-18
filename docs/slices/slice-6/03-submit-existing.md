# 03: Submit creates the registration (all paths)
Status: done (branch slice-6-existing-form, commit 83e16cb)
Blocked by: 01
Type: AFK

## What it delivers

Server-side Existing-form submit in `src/lib/existing-student.ts`: re-checks
everything, creates the registration with the right choice and fee, saves
feedback, handles receipt / scholarship application / "I already have a
scholarship" flag in one transaction, and returns the thank-you token.

## Acceptance

- [x] Re-validates on the server: student exists, term open and not already
      registered, chosen course is one of that term's cards (01), payment
      rules (01), scholarship answers (`parseScholarshipAnswers`), feedback.
- [x] Registration: `choice` from the card, `termCourse` for term + course,
      `feeAmount` = `amountDue` = term fee, `scholarshipPercent` 0, edit
      token + 48h expiry. Student status unchanged.
- [x] Feedback saved in `feedbackAnswers` as `{ aboutRegistrationId, rating,
      comment }` (the latest registration); omitted when empty.
- [x] Pay only → `PENDING_REVIEW` + `PaymentSubmission` + `StoredFile`
      (promote temp receipt, HEIC → JPEG). Consider me → as New form
      (`AWAITING_SCHOLARSHIP` or `PENDING_REVIEW`, `ScholarshipApplication`
      for the chosen course). Tick → `claimsSponsorship`,
      `AWAITING_SCHOLARSHIP` without receipt / `PENDING_REVIEW` with one,
      plus an unresolved `SPONSORSHIP_CLAIM_MISMATCH` flag.
- [x] Tick + consider me together is rejected.
- [x] Concurrent double submit for the same term creates one registration
      (unique student + term) and returns the "already registered" result.
- [x] Initial submit is a student submission, not an audit row.
- [x] Database tests for every path above, including `NEW_STUDENT` for a
      student with no history, `CONTINUE_AFTER_FAIL`, earlier-fail `RETAKE`.

## Notes

- Copy the structure of `submitNewStudentForm` (`src/lib/new-student.ts`);
  extract shared payment / receipt / scholarship-row helpers instead of
  duplicating them.
- Storage helpers: `src/lib/storage.ts`, file names `src/lib/file-rules.ts`.
- Built: `submitExistingStudentForm` (+ `pickStateFromContext`,
  `existingThankYouPath`) in `src/lib/existing-student.ts`. Shared New /
  Existing pieces moved to `src/lib/registration-submit.ts` (contacts, edit
  token, receipt checks, receipt / scholarship rows, row deletes, Storage
  removal); `new-student.ts` uses them unchanged in behaviour.
- Validation errors come back as codes in `error` (`BOTH_TICKED`,
  `RECEIPT_REQUIRED`, `SCHOLARSHIP_ANSWERS`, `FEEDBACK_RATING`,
  `FEEDBACK_COMMENT_LONG`) or a message (receipt / bank); the UI maps them.
- Double submit: the unique (student, term) key keeps one registration; when
  the twin already promoted the same temp receipt, the second gets
  `ALREADY_REGISTERED` too.
- Browser tests: the New-form "closed state" test (closes every term in the
  database) moved to `e2e/new-form-closed.global.spec.ts`, run alone after
  desktop + phone by the `global-state` project in `playwright.config.ts`.
  It raced the other New-form specs before (flaky in parallel, with or
  without Slice 6 code).
