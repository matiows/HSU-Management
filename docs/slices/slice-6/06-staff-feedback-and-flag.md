# 06: Staff side: feedback on history, scholarship flag
Status: todo
Blocked by: 03
Type: AFK

## What it delivers

On the staff student page: the feedback a student gave shown on the course
history row it is about, and the "I already have a scholarship" flag shown
and resolvable by Admin + Super Admin.

## Acceptance

- [ ] Course-history row shows feedback about it (rating x/5 + comment, and
      the registration it came with), visible to every directory role.
- [ ] `SPONSORSHIP_CLAIM_MISMATCH` flag shows on the student page and on the
      registration's history row, labelled "Claims a scholarship: none on
      file".
- [ ] Admin and Super Admin can resolve it (optional short note, audited);
      Teacher and Assistant see it without the Resolve control; a direct
      attempt by them is refused on the server.
- [ ] Database tests: resolve by Admin, refusal for Teacher / Assistant,
      audit row; browser test: Admin resolves a flag.

## Notes

- Pattern: `resolveResultConflict` in `src/lib/students.ts` and the flag UI
  on the student page. Add a permission helper in `src/lib/permissions.ts`.

## Next: ticket 06, starting at tests first (handoff, 18 Dec 2026)

Tickets 01–05 are done on `slice-6-existing-form` (05 = commit ce301c7).
Where things stand for 06:

- Feedback lives on the *new* registration: `Registration.feedbackAnswers =
  { aboutRegistrationId, rating (1–5 or null), comment (or null) }`. Show it
  on the history row whose id is `aboutRegistrationId`, plus which
  registration it came with (term / course of the registration holding it).
- Flag: `StaffFlag` type `SPONSORSHIP_CLAIM_MISMATCH` on the registration
  (raised by submit / edit tick; auto-resolved by an untick on the edit link
  with `resolvedById` null and note "Unticked by the student on the Existing
  student form."; a re-tick raises a new one). Resolve pattern:
  `resolveResultConflict` in `src/lib/students.ts` (audited, entityType
  `StaffFlag`, label `staffFlag.resolve` in `src/lib/student-audit-rules.ts`
  says "Resolved a result conflict": give this flag its own action/label).
- Change history (`listStudentChangeHistory`) already includes StaffFlag
  rows and Registration rows matched by `before.studentId`.
- Gate for 06: re-run `tests/db/student-*.test.ts`,
  `tests/db/result-conflicts.test.ts`, `e2e/student-directory.spec.ts` plus
  all Slice 6 tests (`tests/rules/existing-student-rules.test.ts`,
  `tests/rules/search-limit.test.ts`, `tests/db/existing-student-*.test.ts`,
  `e2e/existing-form-*.spec.ts`, `e2e/existing-form-finished.global.spec.ts`).
  `student-directory.spec.ts` now picks the Result filter by `name` (a
  parallel test's course is called "Result …"; `getByLabel` on a wrapped
  select also matches option text).
- Browser test DB rows: `removeTestData` (`e2e/helpers.ts`) deletes staff
  flags too. Full runs: `npx dotenv -e .env -o -- env CI=1 npx playwright
  test` (listing any `*.global.spec.ts` pulls in every file).

### Student wording written in 04–05 (for the owner's review at FINISH)

Owner-approved copy was used as written (tick, warning, popup, cards,
feedback question/comment/Skip, scale line, "We'll check your
scholarship."). New lines drafted by the agent, in `existingForm`:

| Key | English | Amharic |
|---|---|---|
| steps.feedback | Feedback on your last course | ስለ ባለፈው ኮርስ አስተያየት |
| courseStep.pickCourse | Choose your course | ኮርስ ይምረጡ |
| courseStep.hasScholarshipConfirm (popup button) | Yes, I'm sure | አዎ፣ እርግጠኛ ነኝ |
| errors.course | Choose a course. | ኮርስ ይምረጡ። |
| errors.receiptRequired | Upload a receipt, or tick one of the scholarship options. | ደረሰኝ ይጫኑ፣ ወይም ከስኮላርሺፕ ምርጫዎቹ አንዱን ይምረጡ። |
| errors.choiceChanged | That choice is no longer available. Please choose again. | ይህ ምርጫ አሁን አይገኝም። እባክዎ እንደገና ይምረጡ። |
| thanks.termLabel | Term | የትምህርት ጊዜ |
| thanks.untickNeedsReceipt | To untick this, upload your payment receipt below. | ምልክቱን ለማንሳት የክፍያ ደረሰኝዎን ከታች ይጫኑ። |
| thanks.expired | This response can no longer be edited. | ይህ ምላሽ ከአሁን በኋላ አይስተካከልም። |

Everything else on these pages reuses New-form copy (`newForm.*`).
