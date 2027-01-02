# Code map (read this instead of exploring the whole repo)

Keep this short and current: update it when a slice adds a new area or pattern.

## Where things are

| Area | Path |
|------|------|
| Database schema / migrations | `prisma/schema.prisma`, `prisma/migrations/` |
| Local sample data | `prisma/seed-data.ts` (`npm run db:seed`); optional student scenarios: `scripts/seed-local-half-students.ts` → `scripts/local-student-seed.ts` (see `docs/setup.md`) |
| Student pages (Amharic default, English switch) | `src/app/(student)/`: `register/new`, `register/existing` (late submissions come back with V2) |
| New form (Slice 5) | `src/lib/new-student.ts`, `new-student-rules.ts`; pages `register/new/` (`new-form-wizard.tsx`, `thanks/[token]`) |
| Existing form (Slice 6) | Rules `src/lib/existing-student-rules.ts` (search parsing / matching, course cards + `choice` from the furthest course in catalog order, which registration the feedback question is about (`feedbackRegistration`: only terms that have started), block states, payment ticks, feedback, edit-link rules). Server `existing-student.ts` (search, pick state, submit), `existing-student-edit.ts` (thank-you, edit link, cancel; actor "Existing student form"), `search-limit.ts` (30 searches / 10 min per hashed network, `SEARCH_LIMIT_SECRET`, table `SearchLimit`). Pages `register/existing/`: `find-yourself.tsx` (step 1), `existing-form-wizard.tsx` (picked state / blocks; support contacts once, at the bottom), `existing-steps.tsx` (feedback → course + payment → scholarship → submit), `course-cards.tsx`, `thanks/[token]` (`existing-thanks-panel.tsx`) |
| Payment review (Slice 7) | Rules `src/lib/payment-rules.ts` (payment state and its words, what the thank-you pages say, "Approved by …", waiting time). Server `src/lib/payments.ts` (lists, `getReceipt`, `nextReceiptToReview`, `approveReceipt`, `declineReceipt`, `backToReview`, `receiptFileLink`). Reasons for a decline: `src/lib/decline-rules.ts` (keys, checks), their words in `staff-message-texts.ts`; see Patterns → Reasons stay with staff. Pages `payments/`: `page.tsx` (To review), `not-paid/`, `reviewed/`, `receipts/[id]` (one receipt; `review-form.tsx`, `decline-buttons.tsx` with the popup; `ReceiptGate` keeps the review buttons off until it was seen, rule `reviewWait`), `receipts/[id]/file` (the only way to the file). A student page whose address is a secret adds `SECRET_PAGE` to its metadata; a file path from the browser must pass `isReceiptTempPath` |
| Payment link (Slice 7) | Staff side `src/lib/payment-link.ts` (`ensurePaymentToken`, `sendPaymentLink` for a scholarship claim, `paymentLinkMessage`). Student side `src/lib/payment-page.ts` (`getPaymentPage`, `submitPaymentReceipt`; actor "Payment page") and `register/payment/[token]` (`payment-panel.tsx`, built from `PaymentBlock`). What it shows: `paymentPageState` / `takesReceipt` in `payment-rules.ts` |
| HSU enrollment (Slice 7) | Rules `src/lib/enrollment-rules.ts` (`enrollmentTerm`: the term the page opens on, `termBefore`, `isNewToHsu`, why somebody can't be marked, addresses). Server `src/lib/enrollment.ts` (lists, `markEnrolled` / `markNotEnrolled`: all or none, `enrollmentMessage`, `courseEnrollment` for the student page). Pages `enrollment/` and `enrollment/enrolled`, both `enrollment-page.tsx`; the lists with tick boxes `enrollment-lists.tsx`; student page `students/enrollment-button.tsx`. Who may: `canMarkEnrolled`, `enrollmentActor` |
| Not paid, and cancelling (Slice 7) | Who still has to pay: `src/lib/not-paid.ts` (list, waiting time, `notPaidMessage`), page `payments/not-paid/`. Staff cancel a registration: rules `src/lib/cancel-rules.ts` (when it is refused, the popup's sentences, `changedSince`, who can be deleted), server `src/lib/registration-cancel.ts` (`cancelOffer` = what the popup is built from, `cancelRegistration`, `cancelledMessage`), button and popup `(signed-in)/cancel-registration.tsx` with its action. What is left of a cancelled registration: `src/lib/cancelled-registrations.ts`. Who may: `canCancelRegistration`, `canDeleteStudent`, `cancelActor` |
| Scholarship review (Slice 8) | Rules `src/lib/scholarship-review-rules.ts` (`COVER` = the history action, words, what the page saw: `ApplicationSeen`, `applicationChangedSince`). Server `src/lib/scholarships.ts` (`listToReview` = applications and claims in one list, `listReviewed`, `getApplication`, `applicationMessage`, `approveApplication`, `declineApplication`, `putApplicationBack`, `coverRegistration`). Pages `scholarships/`: `page.tsx` (To review), `reviewed/`, `applications/[id]` (`decline-application.tsx`: the popup and "Back to review"); a claim opens the student page at `CLAIMS_SECTION`. The answers as questions and words: `src/lib/application-answers.ts` (server only). Who may: `scholarshipReview`, `scholarshipsActor`. See Patterns → A covered registration, Deciding about an application |
| Giving a scholarship directly (Slice 8) | Rules `src/lib/scholarship-give-rules.ts` (`scholarshipStanding` = where a student's scholarship stands, from its rows; `coursesToGive`; `claimKnown` = what the claims box says; every word of the popup). Server `src/lib/scholarship-giving.ts` (`studentScholarship` = the section "Scholarship" on the student page, `giveScholarship`, `coveredMessage` = message 4). Button and popup `students/give-scholarship.tsx`, in the section and in the claims box. Who may: `scholarshipsActor`. See Patterns → One scholarship, a row per course |
| Next course covered by the site (Slice 8) | Rules `src/lib/scholarship-cover-rules.ts` (`coverageFor` = whether, from which row; `receiptNeedsAdmin` and its warning; `coveredOrder`). Server `src/lib/scholarship-next-course.ts` (`scholarshipFor` = what `coverageFor` needs, read under the lock; `coverBySite`), used by Submit (`existing-student.ts`) and the edit link (`existing-student-edit.ts`). Taken back by an edit: `uncoverRegistration` in `scholarships.ts`. Tab "Covered automatically": `listCoveredBySite`, `coveredToTell` (also for Home), page `scholarships/covered/`. See Patterns → Covered by the site itself |
| End and undo a scholarship (Slice 8) | Rules `src/lib/scholarship-undo-rules.ts` (`whatUndoTakesBack` = which rows, or the later courses that come first; the popups' words; `undoChangedSince`). Server `src/lib/scholarship-undo.ts` (`undoScholarshipOffers` = what each popup says, by registration; `undoScholarship`, `endScholarship`). What a registration goes back to: `standsWithoutCover` in `scholarships.ts`, for the popup and for the undo. Buttons with their popups: `undo-scholarship.tsx` (student page and application page), `students/end-scholarship.tsx`. Who may: `scholarshipsActor`. See Patterns → Ended or undone |
| Home (dashboard) | Rules `src/lib/home-rules.ts` (`Waiting` = how many and the oldest, every word of a line), `currentAndNext` in `term-rules.ts` (the two terms; not `enrollmentTerm`). Server `src/lib/home.ts` (`homeNumbers(role)`: the terms and the lines in their order, only what the role may see). Page `home/`. See Patterns → A number of what waits, Numbers that are always fresh |
| Numbers in the menu (dashboard) | Which entry has one and what it means for a screen reader: `src/lib/menu-rules.ts`. Server `src/lib/menu-numbers.ts` (`menuNumbers(role)`, only what the role may have), sent by `src/app/api/menu-numbers/route.ts` (an empty 401 or 503 instead of a redirect or an error). Who asks, and when: `MenuNumbersProvider` in `src/components/menu-numbers.tsx`, around the frame in `(signed-in)/layout.tsx`; shown by `SidebarContent` in `staff-shell.tsx`. See Patterns → Numbers that are always fresh |
| Results missing, and warnings about late results (dashboard) | Who took the course, so HSU has a result for them: `tookCourse` in `payment-rules.ts`, the one place that is decided. The directory's filter "Not set (took the course)" is `isResultMissing` / `MISSING_RESULT` in `student-directory-rules.ts`: a filter value, never a result (`RESULT_FILTER_OPTIONS` to look for one, `COURSE_RESULT_OPTIONS` to set one); Home counts with `resultsMissingIn` in `students.ts`, the same rule. Every open warning: `src/lib/late-results.ts` (`listLateResults`, `lateResultWarnings`), page `students/late-results/` (Teacher+; no entry in the menu, its breadcrumb leads to Home) |
| Undo an approval (Slice 7) | Rules: `canBeUndone`, `statusOncePaid` in `src/lib/payment-rules.ts`; `src/lib/undo-rules.ts` (`statusAfterUndo`: does the student's status go back or stay, and why; the popup's sentence; `notAsConfirmed`). Server `src/lib/undo-approval.ts` (`undoOffer` = what the popup is built from, `undoApproval`). Button and popup `payments/receipts/[id]/undo-approval.tsx`. Who may: `canUndoApproval`, `undoActor`. Taking back a decline is `backToReview` in `payments.ts` |
| Change course or term (Slice 7) | Rules `src/lib/course-change-rules.ts` (when it is refused, `whyNotInto` = what can be picked, `choiceAfterChange`, `feesAfterChange`, the popup's sentences, `changedSince`). Server `src/lib/course-change.ts` (`courseChangeOffers` = what the popup is built from, `changeCourse`; `syncFlagsAbout` for result conflicts on the other courses, `correctFlagsAbout` the same after the student's own change). Button and popup `students/change-course.tsx`. Who may: `canChangeCourse`, `courseChangeActor` |
| Warnings on a receipt (Slice 7) | Rules and texts `src/lib/receipt-warning-rules.ts` (`madeWithExistingForm`). Server `src/lib/receipt-warnings.ts` (`sameFileBefore`: earlier receipts with exactly the same file; `choseWithNothingOnFile`), read by `listReceiptsToReview` and `getReceipt` in `payments.ts`. Shown by `payments/receipts/[id]/used-before.tsx`, the receipt page and the "To review" list. Receipts from before: `scripts/fill-receipt-fingerprints.ts` (`docs/setup.md`) |
| Messages staff send to students | Texts `amStaffMessages` / `enStaffMessages` in `src/i18n`, filled in by `src/lib/staff-message-texts.ts` (`messageTexts`, server only). Rules `src/lib/student-message-rules.ts` (which message a reviewed receipt offers, told or not told, `mailtoHref`). Server `src/lib/student-messages.ts` (`receiptMessage`, `readyMessage`, `recordStudentMessage`; table `StudentMessage`, `SENT_BY` = who may send which). The box `src/components/student-message-box.tsx` (edit, language, copy, email app; remembers who took it through `student-message-actions.ts`); the site's full address `src/lib/site-address.ts` |
| Terms (Term dates slice) | Rules `src/lib/term-rules.ts`: the six terms and their Populi label (`pickedTerm`), academic years offered, the term New term suggests, the checks on dates (`checkTermRows`: one message or null per row), and the order of terms (see Patterns → Order of terms). Day arithmetic (`addisToday`, `halfwayDay`) in `date-rules.ts`; when each form opens (`windowState`, the one place "open" is decided; see Patterns → Open for registration) in `catalog-rules.ts`. Server `src/lib/terms.ts` (`createTerms` stores all rows or none, `updateTerm`, `deleteTerm`, `setTermWindow`; all take a lock so two Admins can't save overlapping terms). What an Admin is asked before a save: `src/lib/save-question-rules.ts` (see Patterns → Asked before saving a term). Pages `terms-courses/`: `new-terms-form.tsx` (one or several rows), `term-fields.tsx` (year / term picker and fields shared with the term page), `term-forms.tsx` (details, opening times, delete), `save-question.tsx` (the popup with the question), `term-status.tsx` (`TermListStatus`: the short status in the list; `TermStatus` and the list of both opening times on the term's page) |
| Shared by New and Existing forms | `src/lib/registration-submit.ts` (contacts, edit token, receipt checks, receipt / scholarship rows, deletes, Storage removal); `register/shared/payment-parts.tsx` (`useReceiptUpload`, `PaymentBlock` (bank blocks with Copy; file control hidden once a receipt is uploaded), `TickBox`, `TickConfirmDialog`, `ScholarshipQuestions`), `register/shared/form-errors.tsx` (`useFocusFirstError`, `useTopOnChange`, `FormErrorLine`), `register/shared/thanks-parts.tsx` (`ThanksStatusBlock` (lines from `thanksLines`), `SummaryRow`, `CancelledPage`), `register/shared/receipt-actions.ts` (temp receipt upload / remove), `register/shared/saved-form.ts` (language switch keeps the form: saved to `sessionStorage` on the switch click, taken out by the next page; a new form field must be added to the wizard's snapshot and initial state) |
| Wrong address (404) | `src/components/not-found-page.tsx` (both languages at once), used by `src/app/global-not-found.tsx` (unmatched addresses; needs `experimental.globalNotFound` in `next.config.mjs`) and `src/app/(staff)/not-found.tsx` (staff pages calling `notFound()`) |
| Student text | `src/i18n/am.ts`, `src/i18n/en.ts` (only place for student-facing words) |
| Staff sign-in, first password, sign-out | `src/app/(staff)/` |
| Staff pages (signed in) | `src/app/(staff)/(signed-in)/`: `home`, `account/password`, `staff-accounts`, `terms-courses` (tabs Terms / Courses / Payment / Contacts), `students` (directory list + student page), `enrollment`, `payments` |
| Staff layout, sidebar, breadcrumbs | `src/components/staff-shell.tsx` (`TRAILS` for breadcrumbs) |
| Roles and sidebar sections | `src/lib/permissions.ts` (`canAccess(role, section)`; `studentDirectory` for all roles; one-off helpers such as `canEditStudentProfile`, `canResolveScholarshipClaim`), server-side actor checks in `src/lib/admin-actor.ts` |
| Student directory rules / list / page | `src/lib/student-directory-rules.ts`, `src/lib/result-conflict-rules.ts`, `src/lib/students.ts` (`listDirectory`, `getStudentPage`, status/result/flags, `updateStudentProfile`, `addPastHistory`, `deleteStaffHistory`); list UI in `students/`: `directory-filters.tsx` (dropdowns apply on change, fold on phones; address from `directoryHref`), `student-row.tsx` (columns and cells shared by the normal list and `batch-results.tsx`); `src/lib/student-profile-rules.ts` (profile parsing, duplicate phone/email matching), `src/lib/student-page-rules.ts` (Existing-form feedback on the history row it is about; the scholarship claim: on hold or not, link or "Mark as checked"). Flags: warning boxes with "Mark as checked" (`MarkCheckedForm` in `student-forms.tsx`, note behind "Add a note"); `resolveResultConflict` (Teacher+) and `resolveScholarshipClaim` (Admin+, only for a claim with a receipt; without one it is `sendPaymentLink`, rule `claimNeedsPaymentLink`) share `resolveFlag` in `students.ts` |
| Who is signed in | `src/lib/staff-session.ts` (`requireStaff()`) |
| Audit history | `src/lib/audit.ts` (`auditedChange`, `auditedChangeIn` inside a transaction) |
| Results | `src/lib/result.ts` (`ok`, `fail`, `Result<T>`) |
| Fonts | Files and licences in `src/fonts/`; student font `src/components/fonts.ts`, staff font `src/components/staff-font.ts`. Never `next/font/google` (lint refuses it): a build must not depend on Google |
| Shared UI | `src/components/pager.tsx` (`Pager`: "Showing 1–50 of 120", Previous / Next), `page-header.tsx` (`PageHeader`, `TabbedHeader` for a section with tabs, `SettingsSection` (`wide` for full-width tables, `roomy` for a 32rem panel; title above the fields below 1024px), `StatusBadge`), `payment-badge.tsx` (`PaymentBadge`), `form-parts.tsx` (fields, buttons, messages, warnings, confirm popup, dialog), `styles.ts` (class helpers usable from server components). **Student pages** use the student size: `studentButtonClass`, `studentInputClass`, `studentTextareaClass`, `studentCheckboxClass`, `studentLinkClass`, `<Field size="student">`, `<Dialog size="student">`; text `text-14` / `text-15`, hints `text-13`. Focus outline (`globals.css`): navy, gold inside `.on-navy`; white popups hanging from a navy bar need `.on-light` |
| Receipt file names / paths | `src/lib/file-rules.ts` (term slug, sanitize, Addis timestamp) |
| Private Storage (signed temp upload, promote, HEIC→JPEG, tmp cleanup) | `src/lib/storage.ts`; cron `src/app/api/cron/cleanup-temp-files/route.ts` (`CRON_SECRET`) |
| Default why-we-charge notes | `src/lib/payment-note-defaults.ts` (seeded into Settings) |
| Scholarship answer keys / limits | `src/lib/scholarship-rules.ts` |
| Fee display (Birr/ብር) + receipt validation | `src/lib/payment-display-rules.ts` |

Built so far: Slice 0 (foundation), Slice 1 (staff accounts and roles),
Slice 2 (terms, courses, fee per term, opening window, bank accounts, payment
note, contacts), Slice 4 (student directory), Slice 5 (New form: register,
payment, scholarship step, thank-you / edit / cancel, private Storage),
Slice 6 (Existing form: find yourself, feedback, course cards, payment and
the "I already have a scholarship" tick, thank-you / edit / cancel; staff see
feedback and resolve the scholarship-claim flag), the UI/UX pass and the UI
fixes (shared messages, dropdowns, dates, password field, fixed bars), and
Slice 7 (staff see, approve and decline receipts and tell the
student; the student's payment page and its link; who is enrolled on HSU; who still
has to pay, and cancelling a registration; undoing an approval; warnings on a receipt; changing
the course or term).
The schema still has draft tables for later slices
(`PaymentSubmission`, `Scholarship*`, `LateSubmission`, `StoredFile`, …);
a slice may change them with a new migration.

## Patterns to copy (Slice 2 is the best example)

- **Rules** (pure, no database): `src/lib/*-rules.ts`, e.g. `catalog-rules.ts`.
  Tested in `tests/rules/`. Safe to import in client components.
- **Server functions**: `src/lib/<area>.ts`, e.g. `terms.ts`. Each takes the
  actor's id, checks the role, validates with the rules, writes through
  `auditedChange`, and returns a `Result`.
- **Server actions**: `actions.ts` next to the page (`"use server"`): call
  `requireStaff()`, call the server function, `revalidatePath`, return
  `FormState` `{ error?, message?, values? }`.
- **Forms**: client components with `useActionState`. React 19 resets a form
  after every action, so fields use `defaultValue={state?.values?.x ?? initial}`.
  Controlled forms remount with a `key` after each result (see `WindowPanel`
  in `terms-courses/term-forms.tsx`).
- **Staff messages** (`form-parts.tsx`): one `Message` with four types (info,
  success, warning, error), each with its own icon. End a form with
  `<FormActions error={…} success={…}>buttons</FormActions>` so the result
  shows beside the button; `useSuccessUntilChange(state)` gives `success` and
  an `onChange` for the `<form>` (success hides once a field changes). When
  the button can't hold the message (list rows, popups that close, items that
  disappear) wrap the page in `ActionMessages`, put a `MessageSlot` where it
  should show, and call `useShowMessage()(slot, result)` inside the action
  (`src/components/action-messages.tsx`). After a redirect, open the page with
  `?done=…` and show `DoneNotice` (`src/components/done-notice.tsx`). Browser
  tests: `expectBeside(message, button)` and `expectMessageType` in
  `e2e/helpers.ts`.
- **One save button for many rows** (Course history, `students/result-changes.tsx`):
  a provider holds the picked values, rows with their own forms read it, and one
  form outside the table (`SettingsSection actions={…}`, top right) saves them
  with `saveStudentResults` (all or none). Every way of setting a result goes
  through `setResultIn` in `students.ts` (audit row + conflict check; Add past
  course history, which creates the row, runs the same check itself). Browser
  tests: `saveResults(page, count)`. Rows line up from 1024px because their
  cells are `lg:contents` with the text in two shared, baseline-aligned lines.
- **Several records in one form** (New term, `terms-courses/new-terms-form.tsx`):
  field names start with the row's number (`0.startsOn`, `1.startsOn`), the
  server function checks every row before writing and returns `problems` (one
  message or null per row), and each message shows in its own row with a
  summary beside the button. The rows remount after a refusal or a question, so
  they start from what was sent.
- **Order of terms** (`src/lib/term-rules.ts`): never order a list of
  terms or a student's registrations by `createdAt`, `updatedAt` or the label; use
  the shared rule.
  `termState(term, now)` = open / current / upcoming / past, `hasStarted`,
  `compareTerms` (above 0 = later term). Lists: `termsTabOrder`,
  `termFilterOrder` (directory), `pastHistoryTerms` (only started ones),
  `soonestFirst` (student forms). Registrations: `newestTermFirst`,
  `latestRegistration` (upcoming terms count). The order of *students* in the
  directory is by last activity (`studentActivityAt`), not by term.
- **Open for registration** (`src/lib/catalog-rules.ts`): only
  `windowState(term, form, now)` decides it, `form` being the student form that
  asks (`"new"` / `"existing"`). Staff code that only needs "open for either"
  uses `isOpen(term, now)`. A form without a time set by an Admin opens by
  itself (`automaticOpening`), which depends on the term before it and on having
  courses. That is worked out when reading and never stored, so load terms
  through `withWindows(allTerms)` (`term-rules.ts`; pass **every** term, not a
  filtered list) or, for one term, `withWindow(term, tx)` (`term-window.ts`).
  Never compare the columns yourself: `opensAt` is one time for both forms and
  wins over `newOpensAt` / `existingOpensAt` (only `adminOpening` and
  `openingColumns` know this), all three are empty for an automatic term, and
  `closesAt` can be empty or later than the real closing date
  (`closingMoment`: the halfway day at the latest). Staff text:
  `describeRegistration` (`describeRegistrationShort` in the Terms tab),
  `describeOpening`, `describeClosing`.
- **Asked before saving a term** (`src/lib/save-question-rules.ts`, pure): no
  save may open registration by its automatic time, close a term that is open by
  it, or move another term's automatic opening, before the Admin confirmed it
  ("Close now" is one click). Any new way to change a
  term's dates, courses or window has to ask too. `createTerms`, `updateTerm`,
  `setTermWindow` and `deleteTerm` give `createQuestion` / `updateQuestion` /
  `scheduleQuestion` / `deleteQuestion` **every** term as saved and as planned;
  these compare the openings with `withWindows` + `windowState`. One question
  per save (`SaveQuestion`: closing date, openings, overlaps), or null.
  Unconfirmed, the server saves nothing and returns `{ saved: false, question }`.
  `ConfirmButton` sends `questionKey(question)` back as `confirmed`; when the
  save would do something else by then, that is asked instead. `true` confirms
  anything (tests and scripts only). Words: `questionText`, `openingLines`;
  popup: `QuestionDialog`.
- **Terms a student sees**: always with the "Current" / "Upcoming" line, also a
  single one. `termOptions(terms, copy)` for a dropdown, `termNote(term, copy)`
  for plain text (both in `register/shared/term-options.ts`; plain text has the
  test id `term-note`). The server sends `termStartInfo(term, now)`, or
  `registeredTermStart(term, now)` for the term of a registration (null once it
  is over).
- **A closed student form** names the next opening: `nextNewFormOpening` /
  `nextExistingOpening` (the terms this student could register for) →
  `nextOpening` (`term-rules.ts`; soonest for that form, date already as the day
  in Addis Ababa). Text: `closedText(usual, next, t)` (`closed-message.ts`).
  An opening time is a moment: never pass it to `formatDay`, which would print
  the day before for 12:00 AM; use `addisInputs(moment).date` or `formatAddis`.
  An existing student who is registered in a term that is going to open for them
  gets the block `REGISTERED_AHEAD` instead (`existing-student-rules.ts`, with
  `nextToOpen`).
- **Is it paid?** `Registration.paymentStatus` decides, never "has a receipt":
  `paymentState(status)`, and `historyPaymentState(registration)` for a course in
  a history (null for past courses, which are `NOT_SUBMITTED` too).
- **Changing a registration's payment, or a student's own edit or cancel**: lock
  the registration first (`lockRegistration`, or `lockForStudent` for the student
  forms, both in `registration-submit.ts`), then the student. Otherwise a cancel
  or an edit that is just running could delete or un-pay what staff approved.
  Reviewing is one conditional update on `status: PENDING`, never read-then-write.
  Anything read before the lock may be old: read receipts again after it
  (`receiptRows`), and remove a file already moved to its final place when the
  change is refused.
- **Payment link** `/register/payment/{Registration.paymentToken}`: make the
  secret only with `ensurePaymentToken`, after `lockRegistration`. It is a
  password: never in the change history, a log, or a staff page's own address.
  Links in messages start with `siteAddress()`, never with the request's `Host`.
- **A message to a student**: add its text to `texts` in `amStaffMessages` and
  `enStaffMessages`, and who may send it to `SENT_BY`; make the box's data on the
  server with `readyMessage({ about, … })`, show it with
  `<StudentMessageBox key={message.texts.en.body} message={message}>`. `about` says
  what is remembered when somebody copies it (`StudentMessage.kind` is the text's key:
  never rename one). Was it sent? `lastTold(messages, kind, since)` + `toldText`. When the
  button that led to it goes away, redirect with the registration's id
  (`/students/{id}?message={registrationId}`).
- **Enrolled on HSU** is `Registration.enrolledOnHsuAt` / `enrolledOnHsuById`. Change it only
  with `setEnrolledIn(tx, actorId, registration, at | null)` after `lockRegistration` (it writes
  the change history). Marked means the student's edit link is read-only
  (`isEditTokenActive`), so anything that can change or cancel reads it after the lock.
  Queries for students leave out who did it (`omit: { enrolledOnHsuById: true }`).
- **A number of what waits** (Home, tabs, menu): the file of the list exports a function that takes the
  transaction and returns `Waiting` with the list's own filter (`receiptsToReview`, `scholarshipsToDecide`,
  `coveredToTell`, `studentsToEnroll`, `studentsNotPaid`,
  `lateResultWarnings`); the tab's `count…` uses it too. Never count a list
  anywhere else. Ask the role before reading, not before showing. Counting that fails says so, never 0
  (`HOME_COUNTING_FAILED`).
- **Numbers that are always fresh**: links never prefetch (`StaffLink`), so a click asks the server. The Back
  button doesn't: the browser shows the copy it kept. `<FreshOnReturn copy={randomUUID()} />`
  (`src/components/fresh-on-return.tsx`) on the page reads that again.
- **The frame around the staff pages isn't made again** when staff go from page to page, so nothing counted in
  `(signed-in)/layout.tsx` stays right. The menu asks for its numbers itself: when the address changes, when
  the server made the frame anew (`made`; that is every action that calls `revalidatePath`, so an action that
  changes a number has to), for a click on the page that is open already, and for a page the browser kept.
- **A list that shows students** next to registrations or receipts: read it inside
  `readAtOnce((tx) => …)` (`src/lib/db.ts`). Prisma loads the students with a second query; if one
  cancels in between, the page fails with "Inconsistent query result". The same goes for one
  registration, receipt or flag read together with what it belongs to.
- **Several registrations in one change**: `lockRegistrations(tx, ids)` locks them in a fixed
  order (two colleagues can't block each other); check all of them, then save all or none.
- **Reasons stay with staff**: a student never reads why a receipt was declined
  (`reviewReason`, `reviewMessage`). Queries that run for students `select` only what they
  need, never whole `payments` rows. Every student page carries all of `am` / `en` in its
  page data, so staff texts are separate exports, read only through
  `staff-message-texts.ts` (`server-only`: a build fails if browser code imports it, because
  scripts are shared between pages). Staff's client components get such words as props.
  Tests: `tests/db/decline-reasons-stay-internal.test.ts` (watches the queries), and
  "no reason reaches the browser" in `e2e/payment-decline.spec.ts` (every page, answer and
  script; needs a production build to check the scripts).
- **Does the student have a receipt?** `countsAsReceipt(status)`: a declined one is none.
- **Deleting a registration** also deletes its `StudentMessage` rows
  (`deleteRegistrationRows`, `deleteStaffHistory`, `removeTestData` in the browser tests).
  `deleteRegistrationRows` takes its flags too, also the result conflicts on other courses that
  name it. A new table that hangs on a registration must be added there, or make the cancel
  refuse (`whyNotCancelled`, as for late submissions).
- **After staff cancel a registration** only its audit entry `registration.staffCancel` is left.
  Whoever still needs to know something reads it there (`cancelled-registrations.ts`: message 6,
  "New to HSU"), so what is in `CancelledBefore` keeps its names. Never a token in it.
- **A registration can move to another course or term** (`registration.changeCourse`, or the student's
  own edit). Whatever is decided about it from a page sends back the `termCourseId` that was on
  screen, and is refused when it is another one after the lock (`lockForStudent` → `"moved"`,
  `saveStudentResults`, `approveReceipt`, `declineReceipt`, `markEnrolled`, `CancelSeen`,
  `ChangeSeen`). A new table that repeats the course or term of a registration must be updated in
  `moveRegistrationRows`. What the form first wrote as `choice` is in the oldest such audit entry
  (`receipt-warnings.ts`), and a removed HSU mark in its `before.enrolledOnHsuAt`
  (`endedHsuMarks`): keep those names.
- **What a popup said is what happens**: `CancelOffer.seen` goes back to the server with the
  answer. If it isn't true any more, nothing is changed and staff read what is different.
  The same for `UndoSeen` (`undo-rules.ts`) and `ChangeSeen` (`course-change-rules.ts`).
- **A student's status after an undo**: `statusAfterUndo` decides, from the audit history, never from
  the status alone (Active → Not active → Active looks unchanged). `statusPlan` in
  `status-plan.ts` finds later changes by the action names `student.setStatus` and
  `registration.approveReceipt`: never rename them, and add any new way of setting a student's
  status there. Every such change locks the student (`lockStudentStatus`, after the registration)
  before it writes its audit entry, so the entries are in the order things happened. Compare them
  with each other's `createdAt`, not with `reviewedAt`. What an approval does to a status is
  `statusOncePaid`. A scholarship does the same: action `registration.coverByScholarship` (`COVER`).
- **A covered registration** (`COVERED_BY_SCHOLARSHIP`): only `coverRegistration` makes one, in the
  caller's transaction. Nothing is due, `feeAmount` keeps the full fee (of another term once it moved
  there, `feesAfterChange`), and the scholarship (`ScholarshipGrant.registrationId`) remembers how payment and student stood before. For staff it is
  its own payment state, `COVERED`, never `PAID`. Its waiting receipt counts nowhere as waiting:
  use `TO_REVIEW` (`payments.ts`), never `status: "PENDING"` alone.
- **One scholarship, a row per course**: every covered registration has its own `ScholarshipGrant`,
  carried on from the row before (`carriedFromId`). The newest `ACTIVE` row says where it stands
  (`scholarshipStanding`); without a registration it waits for its course. `coverRegistration` closes the
  open claims of the registration and writes their ids in the history entry (`closedClaims`).
- **Giving one** (`giveScholarship`) works out the offer again under the locks. Without a registration
  there is only the student to lock: `lockStudentWhole`, which also keeps a form out that is being
  submitted for them. Anything that deletes a student looks for a scholarship under that lock first.
- **Covered by the site itself** = `grantedById` null, "by the site" for staff. Only `coverageFor`
  decides, on Submit and after every change on the edit link: ticked, no receipt, the next course (or one
  after a failed one), or exactly the course an Admin gave it for: with nothing on file only that one,
  because the form then offers every course. Everything else stays a claim. The
  student is locked (`lockStudentWhole`) before the scholarship is read, so an ended one never covers.
  Submit makes the registration and its claim as for everybody, then `coverBySite` covers it, which
  closes the claim; `uncoverRegistration` is the exact opposite and opens that claim again. The edit link
  stays open, also for a receipt on the payment page; only an Admin's scholarship ends it
  (`isEditTokenActive`, `takesOne` in `payment-page.ts`).
- **Ended or undone**: both are `REVOKED`. An ended row keeps what it covers. An undone one has `undoneAt`,
  covers nothing and reads as never given: whoever reads `REVOKED` leaves it out (it doesn't keep a deleted
  student on file, and doesn't say "ended"), but walks the chain through it. While the scholarship runs, the
  site covers that course again when the student ticks again. The reason is in the history only. An undo
  takes the locks registration → student, an ending only the student's.
- **A student page never gives a scholarship away** (owner): it goes by `statusForStudent`
  (`payment-rules.ts`), the status before the scholarship, never by `paymentStatus`. A claim that the
  scholarship itself answered still reads as open (`claimOpenForStudent`). Saving goes by the real
  status, and a refusal reads like one after an approved receipt. Tests:
  `tests/db/scholarship-hidden-from-students.test.ts`, "the student never sees it" in
  `e2e/scholarships.spec.ts`, and `e2e/existing-form-scholarship.spec.ts`, where two students do the
  same and everything their browsers get is compared: a new step on the Existing form belongs in there.
- **An application's answers are private**: only `getApplication` loads them, after its own role
  check. Any other query on `ScholarshipApplication` or `ScholarshipGrant` uses `select` and leaves
  out `answers` and `note`, an `update` or `create` too: without `select` it reads the whole row back.
- **Deciding about an application**: every decision goes through `onApplication` (`scholarships.ts`):
  who may, the locks, and `changed` when the page isn't true any more. What follows a decline is
  `afterDecline`, by the payment state alone; the server, the popup, the page and the messages all go
  by it. Which message is ready: `toTell`, by how things stand now, never by the decision.
- **The student's edit link ends** in one place, `isEditTokenActive`. It needs the application's status,
  read under the lock in `lockForStudent`. `thanksLines` needs it too: after a decline the page speaks
  about the payment only.
- **Asked to pay without a receipt**: a new way needs a payment link (`ensurePaymentToken`), its history
  action in `LINK_SENT` (`not-paid.ts`) and its message in `ASKED_TO_PAY`, or "Not paid" says the wrong
  waiting time or "Not told yet". Never rename `registration.declineApplication`.
- **The review buttons wait again** when a receipt goes back to review on the page it was approved
  on: `useReceiptGate().startOver()`.
- **The same file again**: `StoredFile.sha256` is worked out by `fileFingerprint` from the bytes as
  they are stored. A new way for a receipt to come in goes through `promoteTempReceipt` and
  `createReceiptRows`, which write it. It can be missing (older files): that never warns. Never
  read it in a query for students (`tests/db/receipt-warnings-queries.test.ts`). An iPhone picture
  is recognised because `heic-convert` always makes the same JPEG of it; after an upgrade of that
  package, one sent before and one sent after may no longer match.
- **Which form made a registration** isn't stored. `madeWithExistingForm` tells it for a student's
  only registration, from `source`, `choice` and the history. It needs every way of deleting a
  registration to write an audit entry on it with `before.studentId`.
- **Who still has to pay** (`NOT_PAID` in `not-paid.ts`): declined, or `NOT_SUBMITTED` with a
  `paymentToken`. They wait since the last decline, or since the last audit entry in `LINK_SENT`.
  A new way of asking a student to pay adds its audit action there and its message to `ASKED_TO_PAY`.
- **Anything about several courses of one student** (results and their conflicts):
  `lockStudentRegistrations` first, then read again; a cancel may have come first.
- **A student can be deleted now** (`student.staffDelete`): a change to a student goes through
  `unlessDeleted` in `students.ts`; saving something new for one can fail with `isMissingParent`.
- **Private files**: a page links to a route on this site (`receipts/[id]/file`),
  which checks the role every time and sends on to `createDownloadLink` (signed,
  5 minutes, not cached). Never put a signed address in a page, and show pictures
  with a plain `<img>`: `next/image` would keep copies.
- **Dropdowns**: `<Dropdown name label options …>`
  (`src/components/dropdown.tsx`, on Base UI's Select), never `<select>`.
  Works like one in a form: sends `name`, fires the form's `onChange`, follows
  its reset; `defaultValue`, or `value` + `onChange`. A blank choice is an
  option with the value `""`; `placeholder` can't be picked. An option with
  `disabled` shows but can't be picked; say why in its label. `note` is a
  smaller second line, in the list and in the box. On staff pages `wrap` lets long text wrap in
  the box instead of being cut off (needed for a `note`). `required` +
  `requiredMessage` explain a missing choice under the box. Student pages:
  `size="student"` and `error={…}` (no `<Field>` around it). Browser tests:
  `dropdown(scope, name)`, `pickOption(box, value)`, `expectPicked`,
  `openDropdown` (`e2e/helpers.ts`), never `selectOption`.
- **Passwords**: `<PasswordField name label autoComplete>`
  (`src/components/password-field.tsx`), never `<input type="password">`. It
  has the show / hide eye and hides again when the form is sent. Browser
  tests need `getByLabel("Password", { exact: true })`: the eye's name is
  "Show password".
- **Top bars** (`brand.tsx`): `StaffBar` and `BrandBar` stick to the top. `globals.css`
  turns off the bounce (`overscroll-behavior: none`), sets `--bar-height` so
  focus and `scrollIntoView` stop below the bar (`scroll-padding-top`; change it
  if a bar's height changes), and locks the page behind any open `<dialog>`
  (`showModal`). Scrolling panels get `overscroll-contain`. Browser tests:
  `expectFixedBar`, `expectFocusedLabelBelowBar`, `expectPageBehindLocked`.
- **Student messages**: the same `Message` / `FormActions` / `FormError` /
  `FormSuccess` with `size="student"`; field errors with `<Field size="student"
  error>` or `FieldErrorText` (icon included). Thank-you pages keep Save /
  Cancel results in the panel (`ThanksNotice`, `ThanksButtons`,
  `ThanksLeftoverError` in `register/shared/thanks-parts.tsx`), since saving
  rebuilds the edit block.
- **Student form errors**: `<Field error={…}>{(field) => <input {...field} />}</Field>`
  shows the message under the control and links it (`aria-invalid`,
  `aria-describedby`, red border). Buttons stay enabled except while sending
  or uploading; a click with something missing marks every field and calls
  `focusFirstError()`. Server errors go through `newFormErrorText`
  (`src/lib/new-form-messages.ts`) by `code`, never their English `error`.
- **Pages** check access: `requireStaff()` then `canAccess(...)`, else
  `<NoAccess />`.
- Server components can't call functions exported from a `"use client"`
  file; put shared class helpers in `src/components/styles.ts`.
- Times: Addis Ababa (UTC+3), shown on the 12-hour clock; helpers in
  `catalog-rules.ts` (`formatAddis`, `parseAddisTime`).
- Staff dates: `<DateSelect>` (`src/components/date-select.tsx`): day / month
  / year dropdowns sent as one `YYYY-MM-DD` field, so the server reads one
  value. `years="term"` or `"birth"`, `required` for no blank choice,
  `defaultValue` (follows the form's reset) or `value` + `onChange`. Each is
  its own named group, so several fit on one page. Built on `Dropdown`
  (`compact` boxes); a whole date needs 15rem, so give its wrapper
  `min-w-[15rem] flex-1` inside a `flex flex-wrap` row (see `TimeRow` in
  `term-forms.tsx`: time moves under the date only when there's no room).
  Rules in `date-rules.ts`; browser tests use `pickDate` / `expectDate` /
  `dateField`, and `expectBoxesFit` + `CHECK_WIDTHS` measure that no box is
  cut off or covers another (`e2e/helpers.ts`).

## Tests

- `tests/db/helpers.ts`: `resetDatabase` (empties local tables and sign-ins),
  `createStaff`, `registerStudent`, `makeTerm` / `termRow` (a term from its
  Populi label, through `createTerms`), `termDates(label)` for terms written
  straight to the database (dates are required). Test terms open by themselves
  only with `{ automatic: true }`, here and in `createTestTerm`; the site's own
  default is on. Database tests empty the local
  database; run `npm run db:seed` afterwards for sample data. Vitest changes
  the order of the files, so each file must start from its own data. A file that
  leaves an open term behind changes what browser tests see (`db:seed` removes nothing):
  end it with `afterAll(resetDatabase)`.
- Browser tests take the database from `e2e/helpers.ts` (`db`), never a `new PrismaClient()` of their
  own: a client per file ran the local database out of connections (six run at once).
- `e2e/helpers.ts`: `createTestStaff`, `signInAndWait`, `testTag` and
  `removeTestData` (unique data per test so tests run in parallel),
  `createTestCourse(s)`, `createTestTerm` (invented label in a far-off year;
  dates are the label's months unless given, so the term is upcoming and two of
  them are in no fixed order: give `datesIn(year)` or `currentDates()` when the
  order matters or the term must have started; an open term needs a halfway day
  that is still ahead), `expectNoSidewaysScroll`,
  `expectContactsOnceAtBottom`.
- When a term opens by itself depends on the term before it, so browser tests
  about it use a far-off year, or run alone (`e2e/opening-times.global.spec.ts`).
  Give an automatic term its own term just before it, or another test's save
  moves its opening and gets a question. Saves that open registration right away
  are in `e2e/save-question.global.spec.ts`, which moves the terms that are there
  to 1990 while a test runs and puts them back.
  The closed messages show only when no term at all is open, so their tests
  close every other term and run alone too (`e2e/next-opening.global.spec.ts`).
- Tests that create a term through the New term page need a real term, so they
  live in `e2e/term-create.global.spec.ts` (alone, sets 360px itself, deletes
  the terms it made). Run just that file with
  `npx playwright test --project=global-state --no-deps e2e/term-create.global.spec.ts`.
- `e2e/payment-helpers.ts`: registrations with a real receipt in local Storage
  (`createWaitingReceipt`, `addReceipt`), or with a payment link
  (`createRegistration(…, { paymentToken })`), declined (`addDeclinedReceipt`) or asked to pay
  (`addSentPaymentLink`); clean up with `removePaymentData(tag)`. Each receipt is a file of its
  own; pass the same `body` (`ownPicture()`) to two of them for a receipt that was used twice.
  "Approve & next" and "Decline & next" go through every waiting receipt, so their tests run alone
  (`e2e/payments.global.spec.ts`). `tests/db/registered-helpers.ts` does the same for database
  tests, through the real forms. Their files stay in local Storage, named after the student, so
  give each student a name of their own: with a fixed one the tests fail after a few runs.
- `e2e/home-helpers.ts`: `putAway()` takes everything that waits out of every list and moves the terms to the
  1990s, for exact numbers in a `*.global.spec.ts`; call what it returns in `afterEach`. `currentAndNextTerm(tag)`.
- The menu's numbers: `expectMenu(page, { paymentReview: 3, hsuEnrollment: null })` in `e2e/home-helpers.ts` opens the
  menu on phones. A menu link's name has its number in it ("Payment review, 3 to review"), so never find one of
  those three with `exact: true`. `stayOnThisPage` proves that nothing was loaded anew.
- A browser test that opens "Staff accounts" waits with `LONG_PAGE` (`e2e/helpers.ts`): the page lists everybody,
  and a full run leaves hundreds of test accounts.
- `tests/db/existing-helpers.ts`: Existing-form fixtures (catalog, terms,
  history, temp receipts in local Storage). `e2e/existing-helpers.ts`:
  `useOwnNetwork` (own `x-forwarded-for`, so the search limit never trips
  across tests), `createExistingStudent`, `addPastRegistration`,
  `findAndPick`.
- Browser tests that change shared data (close every term, need the last
  catalog course) live in `e2e/*.global.spec.ts`; the `global-state`
  Playwright project runs them alone after desktop + phone. Listing one of
  them on the command line pulls in every file, unless you run that project
  without what it waits for: `--project=global-state --no-deps`.
- On the phone size, `next dev`'s floating tools button covers bottom-left
  buttons and blocks clicks; use the production build below for phone runs
  (not while `npm run dev` is running: both write `.next`).
- Full browser run like GitHub: `npm test` first, then
  `npx dotenv -e .env -o -- env CI=1 npx playwright test` (production build;
  `next dev` times out under full parallel load).

## Gotchas met so far

- Docker must be running for local Supabase (`npx supabase start`).
- `prisma migrate dev` doesn't work in a non-interactive shell: generate SQL
  with `prisma migrate diff`, create the folder by hand, run
  `npx tsx scripts/assert-local-db.ts && npx prisma migrate deploy`
  (details in `docs/setup.md`).
- Repeated local browser runs pile up test staff accounts and slow the staff
  list; `npm test` clears them.
- The Mac's disk filled up once mid-run; check `df -h` if tests fail with
  `ENOSPC`.
