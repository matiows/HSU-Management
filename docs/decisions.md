# Product decisions (owner-approved)

Everything here was decided by the owner. Anything not listed is **undecided**:
ask, don't assume. When a new decision is made, add it here.

## Terms and courses

- Term labels exactly like Populi: `2026-2027: Fall 3 (11-12/2026)`.
- Catalog, in order: `HMA-ETHM-501` መጽሐፍ ቅዱስ ጥናት (Bible Study) →
  `HMA-ETHM-502` ሳይንስ እና ሃይማኖት (Science and Religion) →
  `HMA-ETHM-503` ዕቅበተ እምነት (Apologetics). Codes and names confirmed.
- Fall 1 Bible Study ≠ Fall 3 Bible Study (same subject, different term).
  Say "term" and "course in that term"; never "offering".
- One course per student per term. New students default to Bible Study.
- Courses are managed on an Admin page (Slice 2), Admin + Super Admin only.
  Terms: Admin + Super Admin only.
- One sidebar item, "Terms and courses", with tabs: Terms, Courses, Payment
  (bank accounts and the "why we charge" note), Contacts.

### Courses (Slice 2)

- Admins add, edit, reorder (move up / down) and retire courses; a retired
  course can be brought back. No deleting. A course holds code, Amharic name,
  English name and position; new courses go at the end.
- Codes: capital letters, digits and hyphens; unique. Names are always
  editable; the code locks once anyone has registered for the course (file
  folders and records carry it).
- Retiring only stops a course from being added to terms; terms that already
  have it keep it.
- The three confirmed courses reach production through a migration (owner's
  yes first).
- "Next course" is the next one in the current order. What happens when that
  course isn't running in a term, or is retired: parked until there are more
  than three courses (the owner noted the order may change and a term may not
  run every course).

### Terms (Slice 2)

> **Term dates slice** (owner, 19 Dec 2026): picking the year and term instead
> of pasting the label, and required dates, are built (ticket 01, 26 Dec 2026),
> and so is the order of terms (ticket 02); see **Term dates and order** at the
> end of this file.

- The Admin picks the academic year and the term and enters both dates; the
  site writes the label. Replaces pasting the label from Populi and optional
  dates.
- List order (Term dates ticket 02, replaces the UI/UX pass order): open →
  current → upcoming (soonest first) → past (newest first).
- Editable and deletable until the first student registers. After that the
  year and term (so the label) are locked and the term can't be deleted;
  dates, fee and adding courses stay editable, and a course with registrations
  can't be unticked.
- New terms have every active course ticked; the Admin unticks what isn't
  running. Open / close is for the whole term only.
- Fee per term (same for every course in it), pre-filled from the most
  recently added term, 1600 if there is none. Whole birr above 0. A change
  applies only to registrations made afterwards (each registration keeps its
  fee); it's in the audit history.

### Opening registration (Slice 2)

Updated 26 Dec 2026 (auto-opening ticket 01): terms open by themselves, at a
different time for each form. The rule and the reasons are in **Next term opens
automatically** at the end of this file.

- Each term has an opening time for new students, one for existing students,
  and one closing time for both (Gregorian calendar, Addis Ababa time). A form
  is open from its opening time until the closing time, and never past the
  term's halfway day (Term dates ticket 03; see **Term dates and order** →
  Registration closes by halfway); no closing time means open until then.
- An opening time is automatic unless an Admin sets it. An Admin can go back to
  the automatic time, or turn automatic opening off for the term; then a form
  opens only at a time an Admin sets or with "Open now".
- "Open now" sets both opening times to now; "Close now" sets the closing time
  to now, so neither form opens again by itself.
- Times use the 12-hour clock with AM / PM, both when entered and when shown
  (e.g. "Open until 1 Dec 2026, 6:00 PM"). Admins pick the time from three
  dropdowns: hour (1–12), minutes (00, 15, 30, 45) and AM / PM. A saved time
  on another minute (e.g. from "Open now") is added to the list for that term
  so saving keeps it.
- Picking a date with no time set fills in the earliest time of that day for
  opening (12:00 AM) and the latest for closing (11:59 PM, open until the end
  of that minute); the Admin can change it.
- "Addis Ababa time" is written in the description where times are set, not
  next to every time shown.
- A term needs at least one course to be opened or scheduled, and never opens
  by itself without one.
- Several terms may be open at once. Overlapping windows, or opening while
  another term is open, show a warning (not a block); the other term is never
  closed automatically. The warning compares the same form's times: a term open
  for new students only doesn't overlap one open for existing students only.
- When more than one term is open, the student form asks which term (only
  then). When none is open, students see a "registration is not open" message
  plus the support contacts, or, when an opening is planned, which term opens
  and on what day (auto-opening ticket 02; see **Next term opens
  automatically**).

## Student forms

- Two forms: New and Existing. New-form Track A fields and working i18n copy
  are decided (see Track A below); Existing / scholarship / late wording still
  comes with those slices. No separate pre-submit review step on the New form
  (owner, 17 Dec 2026): thank-you shows a short summary instead. The Existing
  form has no review step either (Slice 6).
- New form student journey (final shape):
  1. Basic info
  2. Course & payment: choose course; pay and/or tick "consider me for
     scholarship" (soft confirm popup) — payment / scholarship UI is Track B
  3. Scholarship questions, only if ticked (required then; receipt optional)
  — then submit (no review step). Thank-you page shows a short summary.
- Existing form flow (Slice 6, final shape): find yourself → optional
  feedback → term (if several) + course cards + payment → scholarship
  questions (only if ticked) → submit → thank-you. Details under **Existing
  student form (Slice 6)**.

### New student form — build split (owner, 17 Dec 2026)

Build is split so registration can ship before Storage / payment upload /
scholarship answers. Handoff: `docs/slices/slice-5/build-split.md`.

- **Track A (Slice 5 core):** basic info → course/term → submit → thank-you.
  Creates Student + Registration. No bank, receipt, or scholarship UI.
- **Track B:** extends the same form with payment + scholarship student path
  and private Storage. Staff queues / grants stay in Slices 7–8 unless a
  Track B decision must land earlier. Track B ships as **extra Slice 5
  tickets** after Track A (not under 7–8). See **Track B** below.
- **Status after pay (Track B / Slice 7 — do not drop):** New-form submit
  leaves the student `prospective`. When staff **Approve** a receipt for that
  student, set status to `active` (Teacher+ can still change status later).
- **Status after pay, Existing form (Slice 6 grill, for Slice 7):** when staff
  Approve an Existing student's receipt, set status to `active` unless the
  student is `graduated` (left alone). The form itself never changes status.
- Track A is build-only; no live students register on Track A alone. No
  backfill or pay-nudge for Track A-only rows when Track B lands.

### New student form — Track A (owner, 17 Dec 2026)

- **Steps:** (1) basic info (2) course/term confirm (3) submit. No review
  step. Back between steps is allowed.
- **Fields:** first name, middle name, last name, primary phone, primary
  email only. Required: first name, phone, email, and at least one of middle
  or last (both empty blocked). Working Amharic/English copy lives in i18n;
  owner may correct wording during testing.
- **Validation:** email must look like an email; phone must have at least 9
  digits after stripping spaces, dashes, and a leading `+` (same digit rules
  as directory match). Store primary email **lowercased**.
- **Duplicates:** match on **primary phone** or **primary email** only
  (email case-insensitive; phone by its last 9 digits, so `09…` and `+2519…` are
  the same, as on the Existing form; owner, 29 Dec 2026). Check when the student leaves the phone or email
  field, and again on submit. On match: block submit, clear message, link to
  Existing student form, show support contacts. No second profile; no
  soft-merge.
- **Starter course:** new students always get the **first active catalog
  course** by Admin order (today Bible Study). Not hardcoded to a code. Only
  open terms that include that course are offered. If none: same closed
  message + support contacts as when registration is closed (with the opening
  date when one is planned, auto-opening ticket 02). When several
  such terms are open, the course step asks which term; course itself is
  fixed to the starter.
- **On submit:** `source = NEW_FORM`, status `prospective`, registration
  `choice = NEW_STUDENT`, fee snapshot from the chosen term (`feeAmount` and
  `amountDue` = term fee), `paymentStatus = NOT_SUBMITTED`, no scholarship
  flags. One DB transaction. Disable Submit after first click; if a race
  creates a duplicate contact match, return the same Existing-form error.
- **Thank-you:** short summary (name, phone, email, term, course) + support
  contacts + **Edit response** link. No pay CTA in Track A.
- **Edit token:** thank-you URL carries a secret token (stored on the
  registration). Edit allowed until **48 hours** after submit or until a
  receipt is **Approved** (Track B / Slice 7), whichever first. Then
  read-only summary + contacts.
- **Edit scope:** basic info; term (only among terms that are still open and
  have the starter course — course stays the starter on that term); cancel.
  Changing term re-snapshots fee/`amountDue` from the new term. Duplicate
  checks run if phone/email change. If the token is valid but their current
  term has closed: basic-info edit and cancel still allowed; term change
  only into still-eligible open terms (if none, info or cancel only).
- **Cancel:** confirm first; then delete the registration; if the student has
  no other registrations and `source = NEW_FORM`, delete the student too.
  Token stops; short cancelled message + contacts.
- **Audit:** token edits and cancel are written to audit history and show on
  the student page change history, with a clear non-staff actor (not a staff
  user). Initial New-form create is a student submission (not an audit row),
  same as other student submissions.
- Existing students: search by name / email / phone, click name, continue. No
  extra confirm; wrong person means search again. No student login (OTP only
  later, if wrong-person picks become a problem). If not found: support
  contacts plus a New-form link (Slice 6). Search details under **Existing
  student form (Slice 6)**.
- Course choice rules: New form → first active catalog course (by Admin
  order); existing student with no course on file → any active course of the
  term, they choose (owner, 26 Dec 2026: most of the 117 have no past courses
  on file, and being offered only the first course was wrong for them);
  passed → next course (after the furthest one taken);
  failed → retake or continue to next;
  result not set → same course again or next. Earlier failed courses never
  passed since can also be retaken. Shown as course cards (Slice 6).
- Being in a course means the earlier ones were passed (owner, 26 Dec 2026), also for
  a student who isn't active. Used when adding course history from HSU's class lists;
  the terms are the ones right before.
- Existing students have an "I already have a scholarship from St. Philip
  College" checkbox (New students don't see it; originally "I have
  sponsorship": the college itself is the sponsor). Ticking it with no active
  grant on file still submits and raises a staff flag (Slice 6 details).
- Late pass/fail entered after registration never changes the registration
  automatically; it raises a staff conflict flag when the new result
  contradicts the **later** registration's course choice (see Student
  directory). Unrelated late grades do not raise a flag.
- Pass/fail and graduation status are set manually by staff.
- The site never enrolls anyone on HSU; teachers do that later.
- Saving half-finished forms: parked.

### New student form — Track B (owner, 17–18 Dec 2026)

Payment + scholarship on the New form, plus private Storage. Staff payment
queue, decline/re-upload UI, grant %, carry-over, remainder links, and
standalone `/scholarship` stay in Slices 7–8. Tickets: extra Slice 5 tickets
after Track A (`docs/slices/slice-5/track-b-spec.md`).

**Receipt required unless scholarship**

- Pay-only: bank pick optional; **receipt required** to submit.
- “Consider me for scholarship” ticked: receipt optional; may also upload
  (both paths allowed on one submit).
- Form stays open with zero active banks (details may be shared outside the
  site). Show active banks when any exist; bank pick is always optional.
  `PaymentSubmission.bankAccountId` may be null.

**Step 2 layout (course & payment)**

- Order: fee → why-we-charge note → banks → receipt → “consider me” at the
  bottom.
- Fee display: number + Birr / ብር (e.g. “1,600 Birr” / “1,600 ብር”). No %
  breakdown on New form (no grant yet).
- Why-we-charge: seed working Amharic/English defaults (Admins edit on Payment
  tab). If a language’s note is empty, hide the note block; still show fee and
  banks.
  - EN default: “This fee helps cover the cost of the online system Holy
    Sophia University uses for registration and courses (costs are managed in
    USD).”
  - AM default: “ይህ ክፍያ ቅዱስ ሶፊያ ዩኒቨርሲቲ ለምዝገባና ለትምህርት
    የሚጠቀምበትን የኦንላይን ስርዓት ወጪ ለመሸፈን ይረዳል (ወጪዎቹ በ USD
    ይተዳደራሉ)።”

**Soft confirm (“consider me”)**

- Click opens confirm first; checkbox stays ticked only after Confirm. Cancel
  leaves it unticked.
- EN title: “Apply for a scholarship?” Body: Scholarships are for students who
  truly cannot cover the course fee. If you confirm, you’ll answer a few short
  questions. (No mention of receipt optional.)
- AM title: ለስኮላርሺፕ ማመልከት ይፈልጋሉ? Body: ስኮላርሺፕ የሚሰጠው የኮርስ
  ክፍያውን በእውነት መሸፈን ለማይችሉ ተማሪዎች ነው። ከተስማሙ ጥቂት አጭር
  ጥያቄዎችን ይመልሳሉ።
- Untick after step 3: answers stay in **client state only** for that
  tab/session; retick shows them pre-filled; submit without the tick creates
  no `ScholarshipApplication`. Refresh loses them (no draft save).

**Scholarship step 3 — working copy (owner may edit in testing)**

- Intro EN: “Fill out this scholarship questionnaire honestly so we can award
  scholarships fairly.”
- Intro AM: ስኮላርሺፑን በፍትሃዊ መንገድ እናዳርስ ዘንድ ይህን የስኮላርሺፕ
  መጠይቅ በታማኝነት ይሙሉ።
- Q1 structured — situation: Employed / Self-employed / Studying (other
  program) / Not employed / Other. AM options: ሠራተኛ · የራስ ሥራ · በሌላ
  ፕሮግራም ተማሪ · ሥራ የሌለኝ · ሌላ.
- Q2 structured — can pay without help: No / Only part of it / Yes, but it
  would be a serious hardship. AM: አይ · ከፊሉን ብቻ · አዎ፣ ግን በጣም ከባድ
  ይሆንብኛል.
- Q3 paragraph EN: Briefly explain why you need a scholarship for this course.
  AM: ለዚህ ኮርስ ስኮላርሺፕ ለምን እንደሚያስፈልግዎ ይጻፉ።
- Q4 paragraph EN: What inspired you to take this course, or what is your
  reason for wanting to study it? AM: ይህን ኮርስ ለመማር ያነሳሳዎት ወይም
  የፈለጉበት ምክንያት ምንድን ነው? (typo "ይፈለጉበት" fixed in the UI/UX pass)
- Q5 paragraph EN: Is there additional information you would like to share
  with us? AM: ሊያጋሩን የሚፈልጉት ተጨማሪ መረጃ አለ?
- All five required when step 3 is shown. Paragraphs: max ~1000 characters;
  hard block over limit; character counter only when near the end (~last 100).
- Answers JSON keys: `situation`, `canPay`, `needReason`, `courseHelp`,
  `other`. Application links to the registration’s course via
  `ScholarshipApplicationCourse` (starter course).

**Submit rows / payment status**

- Pay only: `wantsScholarship` false; `paymentStatus` = `PENDING_REVIEW`;
  `PaymentSubmission` + `StoredFile`.
- Scholarship only: `wantsScholarship` true; `paymentStatus` =
  `AWAITING_SCHOLARSHIP` (new enum value); `ScholarshipApplication` (+ course
  row); no payment/file rows.
- Both: `wantsScholarship` true; `paymentStatus` = `PENDING_REVIEW`; payment +
  file + scholarship rows.
- Fee fields unchanged until a grant (Slice 8): `feeAmount` = term fee,
  `scholarshipPercent` = 0, `amountDue` = full fee.
- `PaymentSubmission.amountExpected` = registration `amountDue` at submit.
  Term change on Edit updates `amountExpected` to the new `amountDue`.
- Later status transitions after grant/decline: Slice 7–8 (not Track B).

**Receipt upload (student)**

- Types: JPEG, PNG, WebP, PDF, HEIC; max 10 MB; one file; clear inline errors.
- Upload to private Storage **temp** on step 2; **Next** blocked until upload
  succeeds. Final Submit only promotes + writes DB rows (HEIC → JPEG on
  promote). Signed temp-upload URL valid **2 hours**. Abandoned temps deleted
  after **24 hours** (daily Vercel cron).
- Replace and Remove allowed on step 2 before submit.

**Thank-you (Track B)**

- Track A summary + Edit + contacts, plus a short path-specific status line:
  receipt pending review / scholarship received / both. No pay CTA (Slice 7 /
  Telegram later).

**Edit / cancel with payment or scholarship**

- Same Track A edit window (48h or until receipt **Approved**).
- Scope unchanged: basic info, term, cancel. Scholarship answers not editable
  via token. Pending `PaymentSubmission` / file stay on the registration when
  term changes (Storage path/name not rewritten); `amountExpected` updates.
- Cancel: delete registration + pending payment/scholarship rows + Storage
  object for that receipt.

**Merge onto Track A**

- Additive; no feature flag. Ticket order: Storage foundations → payment UI →
  scholarship step → submit wiring. Do not show payment upload UI before
  Storage works.

### Existing student form (Slice 6, owner, 18 Dec 2026)

Page: `/register/existing`. Spec: `docs/slices/slice-6/spec.md`.

**Who can use it**

- Every student status may register (no status gate). The form never changes
  status.
- Students with no course history get the starter course (first active
  catalog course), recorded as `NEW_STUDENT`, with no feedback step.
- Already registered in the open term → "You're already registered for this
  term ({course})" + support contacts. No edit link (whoever searched may not
  be the student). With several open terms, only the terms they're already in
  are hidden; the message shows when no open term is left.
- Passed the last catalog course with nothing left to retake → "You've
  finished all courses in the program" + contacts. No registration.
- Blocks show right after the student picks themselves, before feedback.

**Find yourself (search)**

- One box. Name or email: at least **3 characters**, partial match on first /
  middle / last name (and full name), primary and secondary email. Phone:
  only the **full number** (primary or secondary; digits compared, last 9
  digits equal, so `09…` and `+2519…` match). Phone is never shown.
- At most **10 results**; more → "refine your search". Each result shows the
  full name and the **full primary email** (owner accepted the leak risk).
- Not found → "We couldn't find you. Try another spelling, your email or your
  phone. New here? Use the New student form." + support contacts.
- Rate limit: **30 searches per 10 minutes** per device/network; past it,
  "Too many searches, try again in a few minutes" + contacts.
- Student details are read-only on this form ("Registering as {name} ·
  {email}"); to change them, contact support (Super Admin edits the profile).
  Nothing is asked of students with no phone.

**Feedback (optional step 2)**

- Shown whenever the student has a registration in a term that has already
  started (Term dates ticket 02), whatever its result; about the newest such
  term. None: no feedback step. "How was {course}?" 1–5 rating + "Anything we
  could improve?" (max 1000 characters). Both optional; Skip moves on.
- Staff read it on the student page, on the course-history row it is about.
  Stored with the new registration; cancelling the registration deletes it.
  A staff feedback list / report is after V1.

**Course step: term + course cards**

- Term first (only when more than one eligible open term), then course cards
  for that term. Payment sits below the cards on the same step, same layout
  as the New form.
- **The order of the courses decides what comes next, not the terms**
  (changed by the owner, 19 Dec 2026; it was "the course after the latest
  one"). The student's *furthest* course = the one highest in the catalog
  order among all they have taken, whichever term it was in. Retaking an
  earlier course never moves a student back, and missing term dates don't
  matter.
- "Latest" registration = newest term by start date. The feedback question
  counts only terms that have started; the course cards count upcoming terms
  too.
- Cards (a single card is preselected; with several the student taps one):
  - The next course after the furthest one (catalog order), whatever the
    furthest one's result.
  - The furthest course again, when its result is Failed or Not set.
  - Any earlier course the student Failed and never Passed since.
  - Only courses in the chosen open term appear; a retired or not-running
    course simply doesn't appear. No cards → closed-style message +
    contacts. ("Skip a retired course" stays parked.)
- Card text is neutral and never states a result (anyone can open a
  student's form): "The next course in the program" / "Take this course
  again" / "The first course in the program".
- Recorded choice: next after Passed → `NEXT_COURSE`; next after Not set →
  `NEXT_COURSE`; next after Failed → `CONTINUE_AFTER_FAIL`; same or earlier
  course again → `RETAKE`; no history → `NEW_STUDENT` for the first course,
  `NEXT_COURSE` for another one (its card has no second line). Existing
  result-conflict flags handle later contradictions.
- Repeating a passed course is not allowed in V1 (after V1: "retake any
  course").

**Payment and the scholarship tick**

- Same as the New form (fee, why-note, banks, receipt required for pay-only,
  "consider me" + questions), with the fee always in full (grants: Slice 8).
- "I already have a scholarship from St. Philip College" sits just above
  "consider me". The two are exclusive: ticking one unticks and greys out
  the other.
- Always-visible text under the tick; ticking opens a confirm popup asking
  whether they're sure and stating the consequence. The tick stays only
  after Confirm.
- Ticked: receipt optional. No receipt → `paymentStatus =
  AWAITING_SCHOLARSHIP`; receipt → `PENDING_REVIEW`. `claimsSponsorship =
  true`, `wantsScholarship = false`. Raises a `SPONSORSHIP_CLAIM_MISMATCH`
  flag (in Slice 6 always, since no grants exist yet). Nothing else asked.
- The flag shows on the student page; **Admin + Super Admin** resolve it
  (optional note, audited). Teachers and Assistants see it.

**Submit, thank-you, edit**

- No review step; thank-you shows name, email, term, course and a status
  line (receipt pending / scholarship received / both / "we'll check your
  scholarship").
- Same edit link rules as the New form: valid 48 hours or until the receipt
  is approved. Allowed: change term, change course (cards recomputed),
  tick / untick the scholarship tick (same rules: unticking with no receipt
  requires a receipt upload; the flag auto-resolves), cancel. Not editable:
  feedback, scholarship answers, an uploaded receipt.
- Course change: choice recalculated; a pending scholarship application moves
  to the new course; receipt stays (file not renamed). Term change
  re-snapshots the fee and `amountExpected` (as New form).
- Cancel (confirm first): deletes the registration with its feedback,
  pending payment / file / scholarship rows, the flag and the Storage object.
  Never deletes the student.
- Edits and cancel are audited with actor "Existing student form".

**Working copy (owner may edit in testing)**

- Tick: EN "I already have a scholarship from St. Philip College" · AM
  "ከቅዱስ ፊልጶስ ኮሌጅ ስኮላርሺፕ አለኝ".
- Under the tick: EN "Only tick this if your scholarship was approved. If we
  find no scholarship on file, your registration stays on hold until you
  pay." · AM "ስኮላርሺፕዎ የጸደቀ ከሆነ ብቻ ይህን ይምረጡ። በመዝገባችን ላይ
  ስኮላርሺፕ ካልተገኘ፣ እስኪከፍሉ ድረስ ምዝገባዎ ይቆያል።"
- Popup: EN title "Are you sure you have a scholarship?" body "Only confirm
  if St. Philip College approved a scholarship for you. If we find no
  scholarship on file, your registration stays on hold until you pay." · AM
  title "እርግጠኛ ነዎት ስኮላርሺፕ አለዎት?" body "ቅዱስ ፊልጶስ ኮሌጅ
  ስኮላርሺፕ ያጸደቀልዎ ከሆነ ብቻ ያረጋግጡ። በመዝገባችን ላይ ስኮላርሺፕ
  ካልተገኘ፣ እስኪከፍሉ ድረስ ምዝገባዎ ይቆያል።"
- Cards: "The next course in the program" · በፕሮግራሙ ውስጥ ቀጣዩ ኮርስ;
  "Take this course again" · ይህን ኮርስ እንደገና ይውሰዱ; "The first course
  in the program" · በፕሮግራሙ ውስጥ የመጀመሪያው ኮርስ.
- Feedback: "How was {course}?" · {course} እንዴት ነበር?; "Anything we could
  improve?" · ልናሻሽለው የምንችለው ነገር አለ?; "Skip" · ዝለል.
- Finished: "You've finished all courses in the program." · በፕሮግራሙ ያሉትን
  ኮርሶች በሙሉ አጠናቀዋል።
- Already registered: "You're already registered for this term ({course})."
  · ለዚህ ተርም አስቀድመው ተመዝግበዋል ({course})።
- Thank-you tick line: "We'll check your scholarship." · ስኮላርሺፕዎን
  እናረጋግጣለን።

**Settled while building (owner, 18 Dec 2026)**

- ~~Next course already failed earlier and never passed: offered as "Take
  this course again"~~. Can't happen since 19 Dec 2026: the next course is
  always one the student has never taken. A failed furthest course is offered
  again as `RETAKE` (a grant won't auto-apply in Slice 8; staff review), next
  to the course after it.
- No open term, and "none of their courses is running", share one message:
  "Registration is not open right now. If you need help, use the contacts
  below." · "በአሁኑ ሰዓት ምዝገባ ክፍት አይደለም። እርዳታ ከፈለጉ ከታች ያሉትን
  መገኛዎች ይጠቀሙ።" + contacts. Since 26 Dec 2026, "no open term" says when
  registration opens instead, if an opening is planned (auto-opening
  ticket 02); "none of their courses is running" keeps this message.
- Search-step copy approved as written in `existingForm` (`src/i18n/am.ts`,
  `en.ts`): box label, hint, too-short hint, "Click your name to continue.",
  refine (more than 10), New-form link, Amharic not-found and too-many
  lines, "Registering as {name} · {email}" (የሚመዘገቡት፦ …), "Not you? Search
  again" (እርስዎ አይደሉም? እንደገና ይፈልጉ).
- Under "Registering as": "To change your details, use the details below to
  contact us." · "መረጃዎን ለመቀየር ከታች ያሉትን መረጃዎች ተጠቅመው ያግኙን።"
  (shown from ticket 04).
- Feedback step: Skip discards anything typed (no feedback saved); Next keeps
  it. Under the 1–5 buttons a scale line: "1 = poor · 5 = excellent" ·
  "1 = ደካማ · 5 = በጣም ጥሩ" (owner, 18 Dec 2026).
- Thank-you with the tick and a receipt shows both lines: "Your receipt is
  pending review." and "We'll check your scholarship." (owner, 18 Dec 2026).
- Edit link once the registration's term has closed (within the 48 hours):
  read-only, no edits and no cancel; summary + contacts only (owner,
  18 Dec 2026).
- Existing-form "no receipt" message mentions only the receipt, not the
  ticks: "Upload a receipt." · "ደረሰኝ ይጫኑ።" The rest of the agent-drafted
  Slice 6 wording (listed in ticket 06) is approved (owner, 18 Dec 2026).
- Upload instructions say "screenshot of a receipt"; in Amharic the word
  "screenshot" stays in English (owner, 18 Dec 2026). Both forms: field
  label "Screenshot of payment receipt" · "የክፍያ ደረሰኝ screenshot"; "Upload
  a screenshot of a receipt." · "የደረሰኝ screenshot ይጫኑ።"; New form "Upload
  a screenshot of a receipt, or tick “consider me for a scholarship”." ·
  "የደረሰኝ screenshot ይጫኑ፣ ወይም ለስኮላርሺፕ እንድታስቡልኝ ይምረጡ።"; untick
  line "To untick this, upload a screenshot of your payment receipt below."
  · "ምልክቱን ለማንሳት የክፍያ ደረሰኝዎን screenshot ከታች ይጫኑ።". Status lines
  afterwards ("Your receipt is pending review.", "Receipt uploaded.") keep
  "receipt".
- Feedback step name in Amharic: "ስለ ወሰዱት ኮርስ አስተያየት" (not "ስለ ባለፈው
  ኮርስ"); English stays "Feedback on your last course" (owner, 18 Dec 2026).

## Payment

- Fee 1600 (Admin-editable, set per term; see Terms) plus a short "why we
  charge" note: one note for all terms, Amharic and English, edited by
  Admins. Track B seeds working defaults (see Track B); if a language’s note
  is empty at runtime, hide that note on the student form.
- Bank accounts: bank name, account holder, account number. Admins add, edit,
  reorder and turn them off / on; no deleting (receipts point to them);
  turned-off accounts are hidden from students. No limit on how many. Bank
  pick on the New form is **optional** (payment details may be shared outside
  the site); `PaymentSubmission.bankAccountId` may be null.
- Contacts tab: support email, phone and Telegram, plus the Telegram username
  for late audio / video work. All optional. Telegram usernames: 5–32
  letters, digits or underscores, typed with or without "@", shown with it.
- Real bank accounts and contacts are entered on the live site by the owner or
  an Admin after Slice 2 ships.
- One receipt per registration. Payment links open the payment form with
  student / term / course / amount already filled; student picks one of 2–3
  banks (that bank's details shown) and uploads the receipt.
- Counts as paid only after staff **Approve** the receipt, or when a
  scholarship covers the full amount due.
- A student waiting on a scholarship decision can submit without a receipt.
- Bad receipt → same payment form, new upload; history kept.
- Partial scholarship → remainder payment link: **after V1** (owner,
  18 Dec 2026: V1 grants are full only).
- Fee breakdown (full / % / due): after V1, with partial grants. In V1 a
  grant covers the whole fee.
- Staff actions: Approve, Approve & next, Decline (with message), Decline &
  next, Send payment form, Grant sponsorship / send scholarship form.
## Scholarships

- A grant = student + course; active until revoked. **V1: full (100%) only**
  (owner, 18 Dec 2026). Partial % and remainder links are after V1; keep
  `percent` in the schema at 100 for now.
- Active grant auto-applies when moving to the **next** course. Never on a
  retake / repeat of a failed course: staff must review (flag).
- (Slice 8, decided in the Slice 6 grill) "Continue after fail" counts as the
  next course, so the grant auto-applies. Carry-over creates a **new active
  grant for the next course** (same coverage), linked to the old one, so it
  keeps carrying forward and Admins can revoke it per course. Applying grants
  on the Existing form is built in Slice 8; Slice 6 always shows the full fee.
- Form: 2 short structured questions + 3 short paragraphs. New-form working
  wording and keys are under **Track B** (owner may edit in testing).
- Inside registration it's the conditional step 3 above. ~~A standalone
  scholarship form also exists (anytime / staff-sent links)~~: after V1 (owner,
  26 Dec 2026), following the same course rules as the Existing form (next after the
  furthest course taken).
- Which course they can apply for: New → first active catalog course (by Admin
  order); passed → next; failed → failed course or next; result not set →
  previous and/or next. "Next" = after the furthest course taken, as on the
  Existing form (19 Dec 2026).
- Approve and Decline each have a default message; staff can edit it for that
  one send without changing the saved default. ~~Archive is silent.~~ No Archive
  (owner, 26 Dec 2026).
- Review: Admin + Super Admin only.

## Late submissions

- Always open; anyone with the link; student searches and selects themselves.
  Must match a student / registration we already have. No active-student gate.
- Pick course + week 1–8 + type: ተግባራዊ ልምምድ, ውይይት, ግላዊ ምልከታ,
  አጋማሽ ፈተና, ጥናታዊ ጽሑፍ, ፈተና.
- One required question: why was it late? Thank-you page only after submit.
- On site: PDF and images. Audio / video / large files: the form shows a
  Telegram username to send them to.
- Staff read it on our site and continue on HSU. No Telegram alerts for these.

## Staff site and roles

- Staff log in with email + password (Supabase Auth). The Super Admin creates
  each account with a temporary password; staff must change it at first
  sign-in. No email sending needed.
- First Super Admin: created by a one-time command with the owner's name and
  email (prints a temporary password). Production run only with the owner's yes.
- Super Admins can create other Super Admins; the last active Super Admin can
  never be demoted or deactivated.
- Temporary passwords are generated by the site and shown once (copy button).
- Staff passwords: at least 8 characters, including a letter and a number.
- Forgotten password: a Super Admin clicks "Reset password", which gives a new
  temporary password (must be changed at next sign-in).
- Super Admin can change name and role, deactivate and reactivate. No
  permanent delete.
- Staff account holds name, email, role only.
- Signed in until Sign out, or after 7 days of not using the site.
- Repeated wrong passwords: our own per-email limit (Supabase's built-in one
  counts all staff together, because every sign-in comes from our server).
  After 5 wrong passwords within 15 minutes, that email waits 15 minutes.
  Cleared by a successful sign-in or a Super Admin password reset. Applies to
  emails without an account too (same message), and wrong "current password"
  tries on the Change password page count as well.
- Deactivate account and Reset password ask for confirmation first.
- Reset password also signs the person out everywhere (Supabase behaviour).
- After sign-in: staff home with name, role and links only to the sections
  their role can use ("Coming soon" until built).
- Opening a page the role can't use: links are hidden; a direct visit shows
  "You don't have access to this page".
- Staff can change their own password (current + new).
- Audit history records account changes (created, role/name changed,
  deactivated, reactivated, password reset), not sign-ins.
- Staff accounts page: Super Admin only. A Super Admin can't deactivate
  themselves or change their own role. Email can be edited (audited).
- A deactivated account trying to sign in sees "This account has been
  deactivated. Contact a Super Admin."
- The new password must differ from the temporary one.
- Who can view the late submissions list: decided in Slice 9.
- Fixed roles: Teacher, Assistant, Admin, Super Admin.
  - Student directory (view): Teacher, Assistant, Admin, Super Admin
  - Pass/fail and student status: Teacher, Admin, Super Admin
  - Student profile edit: Super Admin only
  - Terms and courses: Admin, Super Admin
  - Payment review: Assistant, Admin, Super Admin
  - Scholarship review: Admin, Super Admin
  - Resolve "I already have a scholarship" flags: Admin, Super Admin
  - CSV import: Admin, Super Admin
- Staff site is English only. Main address (`/`) is the staff sign-in page.
- Every staff change is recorded in the audit history (who, when, what, before,
  after). Student submissions are their own records, not audit entries.

## Student directory (Slice 4)

- Sidebar label: **Student directory**. One section for all four roles. Edit
  controls are hidden or disabled for roles that cannot use them (Assistants
  are view-only; profile edit is Super Admin only).
- Flow: directory list → click a student → student page (profile, course
  history, Teacher+ status and pass/fail, change history). No staff "add
  student" in V1; new students come from the New student form (Slice 5). The
  117 loaded profiles are found and maintained here.
- List: always show everyone on open (paginated, 50 per page). Search and
  filters narrow the list. Sort: most recent activity first — whichever is
  newer between the student's last profile/status update and their latest
  registration.
- Search: one box; partial match on first / middle / last name, email, or
  phone, including secondary email and secondary phone. Phone match compares
  digits only (ignore spaces, dashes, and a leading `+`), and only when the
  query looks like a phone (digits and phone punctuation), so digits inside a
  name do not become a phone search.
- Filters: student status; catalog course; term; result (Passed / Failed /
  Not set). Status filters the student record. Course, term, and result match
  students who have **at least one** registration matching the chosen filters
  (AND). Term filter alone is enough to list without typing a search.
- List columns: name, phone, email, status, latest course + term + result.
  Each row opens the student page. Name: title (when set) + first / middle /
  last. Empty latest course cell: "No course yet". Filled cell: English course
  name · term label · result (Not set / Passed / Failed). Latest registration
  for that cell is the one in the newest term, by start date (Term dates
  ticket 02; it was the last one added or edited).

- Batch pass/fail: available only when **both** course and term filters are
  set. Checkboxes on the list; "select all" means the current page only.
  Teacher+ set Not set / Passed / Failed for the selected students' matching
  registration, with a confirm that shows the count. Student status is never
  batch-edited.
- Student page — profile (empty fields are hidden, see UI fixes, second
  review): show all imported Populi fields (name parts, phones,
  emails, gender, date of birth, address, education, church role/parish,
  program, application term / id) plus status and source. Hide Telegram
  fields (Slice 10). Source and application id are read-only. Super Admin
  edits the other shown fields. Duplicate phone or email (another student
  already has it, phones by their last 9 digits): warn and name the other
  student, but allow save.
- Student status: all six values (active, graduated, not active, withdrawal
  submitted, prospective, deferred). Teacher+ change with a confirm. One
  student at a time.
- Course history: newest term first, by start date (Term dates ticket 02).
  Editing a result doesn't move its row. Each row shows term, course, result,
  and registration choice (new / next / retake / …). Payment and scholarship
  details wait for Slices 7–8.
- Pass/fail on a history row: Teacher+ choose Not set / Passed / Failed, with
  a short confirm. Audited. Changing a result never auto-edits a later
  registration.
- Result conflict: when the saved result contradicts how a **later**
  registration (in a later term, not added later; Term dates ticket 02) chose
  its course (e.g. they took "next course" after this one and this one is then
  marked Failed; or they chose retake / continue-after-fail and this one is
  then marked Passed), create a
  `RESULT_CONFLICT` staff flag on the registration whose result was just
  saved, show it on the student page and on that history row. One
  unresolved flag per conflicting later registration; each flag’s note
  names the later course, term, and choice. Do not flag every late grade —
  only real contradictions. On every result save: auto-resolve unresolved
  `RESULT_CONFLICT` flags for that registration that no longer apply;
  create new flags only for conflicts that still apply and aren’t already
  open for the same later registration. Teacher+ can resolve a flag on the
  student page (optional short note, audited). No separate flags inbox in
  this slice.
- Registration choice labels (staff English): New student, Next course,
  Retake, Continue after fail, Staff-added history, Imported history.
- Date of birth: show as e.g. 3 Jan 1998; Super Admin edits with a date
  picker.
- Add past course history (for the 117 and corrections): Teacher+ pick a term
  that has started (Term dates ticket 02) and a catalog course, set result in
  the same step (it gets the result-conflict check like any saved result);
  choice = staff-selected history; fee snapshot = that term's fee; payment status =
  not submitted; amount due = fee. Still one course per student per term. If
  the course is not yet on that term and the term is **not** open for
  registration, saving adds the course to the term (audited). If the term is
  open, block and tell staff to ask an Admin (or pick another term). The term
  itself must already exist under Terms and courses.
- Delete history: Teacher+ may delete a **staff-added** history row only
  (confirm). Rows created by student forms are not deletable in this slice.
- Change history on the student page: compact list of recent staff changes for
  this student (status, results, profile, flags, history add/delete), last 20
  with "show more". Visible to everyone who can open the directory. Audit
  records are still written for every change even without opening this panel.
- Out of scope for Slice 4: creating students, payment/scholarship UI, CSV
  import, Telegram, a global flags inbox, select-all across pages, paste-many
  search.

## CSV import

- Parked until after V1 (owner, 17 Dec 2026). The 117 students from the
  Populi PDF are already in production through a one-off load; results and
  status are entered by hand in the student directory (Slice 4). The file
  source question (our template or Populi's export) is open for later.
- Template columns: name, phone, email, status, last course, last term, last
  result, optional scholarship course and %.
- Duplicates matched by phone / email → update the existing student, after a
  review summary (new vs update) shown before saving.
- Statuses: active, graduated, not active, withdrawal submitted, prospective,
  deferred. Use the CSV status if given, else prospective.

## Files

- V1: private Supabase Storage, staff access only through the staff site.
  Google Drive sync later (the site keeps its own file index).
- One private bucket (e.g. `hsu-files`). Browser never uses the service role.
  Student upload: server issues a short-lived signed upload URL into `tmp/…`
  (2 hours). On submit the server moves into the final path and writes
  `StoredFile`. Staff later get short-lived signed download URLs only through
  staff pages (Slice 7+). No public bucket policies.
- Folder: `HSU/{term}/{course}/{type}/` where `{term}` and file `TermShort` are
  the same slug from the Populi label (e.g. `2026-2027_Fall_3`, parentheses
  date dropped); `{course}` = catalog course code (e.g. `HMA-ETHM-501`);
  `{type}` for receipts = `receipt`.
- File name:
  `FirstName_LastName_TermShort_CourseCode_Type_YYYYMMDD-HHMMSS.ext`.
  First + last when both exist; if last empty, first + middle. Sanitize: keep
  Latin and Ethiopic letters, digits, `_`; spaces → `_`; strip other
  punctuation. Timestamp in Africa/Addis_Ababa.
- Receipts: JPEG, PNG, WebP, PDF, HEIC; max 10 MB. HEIC converts to JPEG on
  promote (final path stores `.jpg`). Abandoned `tmp/` objects deleted after
  24 hours via daily Vercel cron.

## Language and look

- **Don't translate everything into Amharic** (owner, 19 Dec 2026). In Amharic
  text, words people normally use in English stay in English, e.g. month
  names ("4 Jan 2027"). Don't write them in Amharic letters.
- Student pages: Amharic default, English switch; the browser remembers the
  choice; `?lang=en` opens a link in English. No student home page; students
  arrive by direct links (`/register/new`, `/register/existing`,
  `/late-submission`; `/scholarship` is gone since Slice 8).
- Student font: Noto Sans Ethiopic.
- Both fonts are files in the project (`src/fonts/`), so a build doesn't depend on
  Google (owner, 29 Dec 2026).
- Staff site look (owner's request): a minimal, dense dashboard, not a plain
  page. Full-width navy bar across the top with the gold line along its
  bottom edge (college name and seal on the left). Left sidebar below it with
  Home and the role's sections (unbuilt ones marked "Soon"); small text (13px
  base); an account menu at the right of the navy bar with name, email, role,
  Change password and Sign out. On phones the sidebar opens from
  a menu button. Staff font: IBM Plex Sans.
- We are **St. Philip College**, under Holy Sophia University; we are not HSU.
  Header: "St. Philip College" with a smaller "Holy Sophia University" line
  underneath. Amharic name: ቅዱስ ፊልጶስ ኮሌጅ.
- The only HSU logo use: a small HSU seal beside the "Holy Sophia University"
  line, as the parent university's mark. St. Philip College itself is text.
  The "Holy Sophia University" line stays in English on Amharic pages too.
- Colours from the HSU logo: navy `#0D1D41` main, gold `#FFCF01` highlights
  (buttons, dividers), deeper gold `#D2B417`, white. Focus outline: navy on
  light backgrounds, gold only on navy (changed in the UI/UX pass,
  19 Dec 2026; gold focus was invisible on white and gold). One soft
  navy-to-darker-navy gradient, on the sign-in page panel only.
- Placeholder Amharic page titles are corrected together with the form
  wording (before Slices 5, 6, 8, 9).

## Telegram

- Students: notify + website links only (no forms inside Telegram). Connect via
  a one-tap personal link after submitting. Messages: please pay, payment
  approved / declined, continue scholarship, scholarship approved / declined.
  Amharic by default; English only if the student switches it in the bot. Not
  in V1: registration-open reminders, late-work alerts. The site must work
  fully without Telegram.
- Staff (parked, after V1): separate alert groups for scholarship requests and
  payment reviews (summary + receipt preview).

## Parked (after V1)

- Finance view (1600 in, about 800 site cost, scholarships from the surplus).
- Graduation form (program feedback, future interest, how they can help).
- Google Drive sync, saving half-finished forms, automatic receipt reading,
  staff Telegram alerts.
- Retake any course, including one already passed (owner, 18 Dec 2026; V1
  allows only courses not yet passed).
- Staff feedback list / report: all course feedback per course and term with
  average rating (V1 shows feedback on the student page only).
- Partial scholarship grants (%), fee breakdown and remainder payment links
  (V1 grants are full only).
- Email the thank-you / edit link to the student after they submit, so a
  closed tab doesn't lose it (owner, 19 Dec 2026; needs email sending, a
  later build). Until then the thank-you page says nothing extra.

## The end of V1 (owner, 29 Dec 2026)

- **V1 ends with** Scholarships (Slice 8), the staff dashboard, a clean-up and the owner's trial run.
  Late submissions (Slice 9), the student Telegram bot (Slice 10) and the rest of "Ready to launch"
  (Slice 11) move to V2.
- **Backup and keep-awake** stay in V1 and are running: every night, outside this public repository
  (`docs/setup.md` → Backup).
- **Home becomes a dashboard** for every role: what waits for them, how many, and how long the oldest
  has waited; a click opens that list. Quiet when nothing waits. The same numbers stand in the menu.
  - Everyone: students registered for the current term.
  - Teacher: still to enroll on HSU, results missing after a term ended, warnings about late results.
  - Assistant: receipts to review, not paid.
  - Admin: all of these, scholarships to decide, and "Covered automatically" not told yet.
  - Super Admin: also staff who haven't signed in yet.
  - No emails and no Telegram alerts in V1.
- **Removed from the site until V2:** the public page `/late-submission` and "CSV import" in the menu.
- **Answers on the dashboard** (owner, 2 Jan 2027; spec and tickets in `docs/slices/dashboard/`):
  - **Registered** always shows two terms, the current one and the next one (the owner's own idea, instead
    of one term that changes halfway).
  - **The menu number** of Payment review counts only receipts to review. Students who haven't paid show on
    Home and on their tab: staff are waiting for them, it isn't work.
  - **The old Home goes:** the list of sections and the three numbers about staff accounts.
  - **Results missing** counts only students who took the course: paid, covered by a scholarship, ticked as
    enrolled on HSU, or added to the term by staff. Somebody who never paid and was never enrolled has no
    result on HSU and stays under "haven't paid yet". The directory's Result filter gets this as one more
    choice.
  - **A student who stops halfway** gets the result Failed, so taking the course again is a repeat. Their
    status can be "Withdrawal submitted" besides. A separate result "Withdrew" isn't in V1.
  - **No dot on the menu button** on phones: something waits most days, and Home shows it.
  - **Set while building ticket 01 (for the owner to confirm):** "Registered" stands above "Waiting", as in
    the spec's table. Without any term Home says "There are no terms yet." After the Back button the last
    numbers can show for a moment before the new ones come.
  - **Set while building ticket 02 (for the owner to confirm):** a past course that staff added or that came
    with the course history counts as taken, so with the result "Not set" it is a missing result. The list
    of warnings also shows the saved result (Passed / Failed). In the directory the search box has its own
    row on tablets and small laptops, so that the longer filter "Not set (took the course)" can be read.
  - **Set while building ticket 03 (for the owner to confirm):** the numbers in the menu come a moment after
    the page; until then the ones from before stay. When they can't be counted there is none, without a
    message (Home says it). An answer that takes longer than 15 seconds counts as failed.

## UI/UX pass (owner, 18–19 Dec 2026)

Review of every student and staff page (1280px and 360px, Amharic and
English, all four roles). Findings and ids: `docs/slices/ui-pass/findings.md`;
spec and tickets: `docs/slices/ui-pass/`. The owner saw the obvious-fix list
(O1–O21) and vetoed none. Answers to the discussion items:

- **D1 Language switch** keeps everything typed (and an uploaded receipt)
  when the student switches language mid-form, for that browser tab only.
  Nothing is stored on the server; closing the tab loses it ("saving
  half-finished forms" stays parked).
- **D2 Keeping the edit link:** no change on the thank-you page now; emailing
  the link is parked (see Parked).
- **D3 Focus outline:** navy on light backgrounds, gold on navy (student and
  staff sites). Replaces "gold for focus" under Language and look.
- **D4 Batch mode** (directory with course + term filters, Teacher+): the
  last column shows each student's result in the filtered course and term
  (Not set / Passed / Failed) instead of their latest course. Normal list
  unchanged.
- **D5 Student page order:** Flags → Course history → Status → Add past
  course history → Profile → Change history. The header under the name shows
  status, phone and email, so basic contact details are visible without
  scrolling.
- **D6 Existing form contacts:** the "Registering as" box keeps the name,
  email, "Not you? Search again" and the change-details line; the full
  support contacts move to the bottom of the page.
- **D7 Receipt upload:** keep the browser's own file control (its English
  "Choose File" stays); hide it after a successful upload so "No file chosen"
  never shows next to "Receipt uploaded". Replace / Remove as today.
- **D8 Bank accounts on the student forms:** one block per bank with the
  bank name, holder and account number on separate lines (number large), and
  a Copy button: EN "Copy" → "Copied", AM "ቅዳ" → "ተቀድቷል". The optional
  "Bank (optional)" dropdown stays below.
- **D9 Thank-you edit form:** heading EN "Edit your registration" · AM
  "ምዝገባዎን ያስተካክሉ"; a Close button (EN "Close" · AM "ዝጋ") next to Save
  hides the form without saving; the term field label becomes "Term" ·
  "ተርም" (was "Open terms").
- **D10 Cancelled page:** the heading is the existing cancelled line ("Your
  registration was cancelled." · "ምዝገባዎ ተሰርዟል።", no "Thank you"), then a
  link back to the same form with the existing wording ("Go to the New
  student form" / "Go to the Existing student form"), then contacts.
- **D11 Cancel popup, Amharic:** the keep button says "አይ፣ ይቆይ" (was
  "አቁም"). English stays "Keep it".
- **D12 Step counter:** none; the step name stays as it is.
- **D13 Directory filters:** dropdowns apply as soon as they change (search
  still applies on Enter or Apply). On phones the filters fold behind a
  "Filters" button showing how many are set, e.g. "Filters (2)"; desktop
  unchanged.
- **D14 Terms list order** (replaced by Term dates ticket 02, see **Term dates
  and order**)**:** open terms first, then scheduled, then the rest;
  each newest first by start date (open-before-scheduled added while building
  ticket 11, 19 Dec 2026). Replaces the order under Terms (Slice 2). The order
  by label for terms without a start date is gone: since Term dates ticket 01
  every term has one.
- **D15 Staff wording:** "Teacher+" in staff descriptions becomes "Teachers,
  Admins and Super Admins". The batch button reads "Set result for {n}
  selected" and, with none ticked, is disabled with "Select students first".
  The Payment tab's bank text stays as it is (owner's choice).
- **D16 Amharic word for term:** "ተርም" everywhere on student pages (replaces
  "የትምህርት ጊዜ"; exact strings in ticket 05).
- **D17 Scholarship Q4 (Amharic):** "ይፈለጉበት" → "የፈለጉበት".
- **D18 Wrong address (404):** one branded page in both languages at once:
  college header, AM "ገጹ አልተገኘም።" + "የተሰጠዎትን አገናኝ ያረጋግጡ፣ ወይም
  ከታች ያሉትን መገኛዎች ይጠቀሙ።", EN "Page not found." + "Check the link you
  were given, or use the contacts below.", support contacts. Used for every
  wrong address, staff included. The college name in the bar and the contacts
  box are in English only (owner, 19 Dec 2026).
- **D19 Staff date fields:** day / month / year dropdowns (month by name,
  e.g. "Jan") instead of the browser date picker, everywhere staff enter a
  date (term start / end, opening and closing dates, date of birth).
  Years offered (ticket 12, 19 Dec 2026), counted from the current year in
  Addis Ababa: term dates and opening / closing dates 2024 to this year + 2,
  oldest first (2024–2028 in 2026); date of birth 100 years ago to 15 years
  ago, newest first (2011 down to 1926 in 2026). A saved date outside the
  range still shows its own year. Optional dates have a blank choice ("Day",
  "Month", "Year"); picking it in any of the three clears the whole date. A
  day that doesn't exist (e.g. 31 Feb) is refused under the date.
- **Unanswered scholarship question** (ticket 02, 19 Dec 2026): each one shows
  EN "Answer this question." · AM "ይህን ጥያቄ ይመልሱ።" under it.
- **Next course by course order** (ticket 13, 19 Dec 2026): the Existing form
  offers the course after the furthest one taken, not after the latest term.
  Details under Existing student form → Course step.
- **D20 Student form layout:** the owner found the Existing form unclear ("a
  bunch of text in the middle of the page"). Two agent mockups were rejected.
  The owner will redesign the student forms in a separate chat; that work is
  not part of this pass.

## Term dates and order (owner, 19 Dec 2026)

Why: term dates were optional, so the site couldn't reliably say which term
came after which. Accepting that was a design mistake. From now on every term
has a start and an end date, and those dates are the only source of term
order. Spec and tickets: `docs/slices/term-dates/`.

**Dates**

- Start and end date are required: by the form, the server and the database.
- The 18 terms on the live site (dates were whole calendar months, not the
  real ones; no registrations) were deleted on 19 Dec 2026 at the owner's
  request, so every term is created again with real dates. Students, courses,
  the bank account and staff stayed.
- They are the **learning** dates of the term. Registration opening and
  closing times stay separate.
- Months aren't stored separately; they are worked out from the dates (one
  fact in one place).
- The dates come from the Admin. HSU's dates aren't exact calendar months, so
  nothing is pre-filled. If the real dates show a clear pattern, pre-filling
  may be proposed then.
- Terms may not overlap; gaps between terms are fine.
- Dates must include at least some of the months in the term's label;
  otherwise they are refused (catches a wrong year).
- Admins may change dates at any time. If the change moves the date
  registration closes, the site shows the new closing date and asks to
  confirm. Audited.

**Creating terms**

- The label is written by the system, never pasted: the Admin picks the
  academic year and one of six terms: Fall 1 (9-10), Fall 3 (11-12), Spring 1
  (1-2), Spring 3 (3-4), Summer 1 (5-6), Summer 3 (7-8). Same text as Populi,
  e.g. `2026-2027: Fall 3 (11-12/2026)`; Spring and Summer use the second year
  of the academic year.
- Only these six. A new kind of term is a code change.
- New term opens with the next missing term chosen. "Add another term" adds
  the following one on the same page. One Save stores them all; each needs its
  own dates.
- With no terms on the site, New term opens with the term whose label months
  include today, or the one after it when today is past the halfway day of
  those months (owner, 26 Dec 2026: on that day it is Spring 1 (1-2/2027)).
- Academic years offered: 2024-2025 to the one starting next year (2027-2028
  in 2026), so one is added each year (owner, 26 Dec 2026).

**Order of terms**

- Current = start and end dates include today (Addis Ababa, both days
  included). Upcoming = not started. Past = ended. Open = registration is
  open. A term that is open and current shows once, under open.
- Several open terms go soonest start first, and so do upcoming terms in the
  Term filter, as on the student forms (set while building ticket 02, 26 Dec
  2026).
- Terms tab: open → current → upcoming (soonest first) → past (newest first).
- Directory Term filter: open → current → past (newest first) → upcoming.
- Add past course history: current → past (newest first). A term that hasn't
  started isn't offered, and the server refuses it.
- Student forms: open terms only, soonest start first.
- Course history on the student page, "latest course" in the directory,
  result-conflict warnings ("later" course) and the feedback question: by the
  term's start date, newest first. Not by when a row was added or edited. A
  registration for an upcoming term counts as the latest, except for the
  feedback question.
- Feedback question: about the newest term that has already started (Addis
  Ababa time), so it never asks about a course that hasn't begun. No started
  term: no feedback step (owner, 26 Dec 2026).
- The next course offered stays by course order (UI pass ticket 13).

**Registration closes by halfway**

- A term takes no registrations past the middle of its learning dates, even
  with no closing time or a later one, whether or not another term is open.
  Admins can close earlier. Staff see the real closing date.
- The last day is start + half the number of days, rounded down, until 11:59
  PM Addis Ababa time (1 Nov – 31 Dec → 1 Dec). The number of days counts both
  the first and the last day: 4 Jan – 28 Feb is 56 days → 1 Feb (owner,
  26 Dec 2026).
- A date change is refused when it would leave a scheduled opening after the
  new closing date; the message asks the Admin to move the opening time first
  (owner, 26 Dec 2026). Otherwise staff would see "Opens on …" for a term that
  never opens.
- "Open now", a schedule that starts after the last day, and a closing time
  after it are refused with a message naming the last day.
- Set while building ticket 03 (26 Dec 2026): only a term with an opening time
  has a closing date that can move, so other date changes save without a
  question. The question says plainly when the new dates close registration
  right away or open it again, and names a term that would then be open at the
  same time. A saved closing time that ends up after the halfway day stays
  stored; the earlier of the two counts. A scheduled term shows both dates
  ("Opens on …, closes …").
- On the student forms and their thank-you pages every term shows a tag and its
  start date, also when only one is open (auto-opening ticket 02, 26 Dec 2026;
  before, only with several terms to choose from): "Current" · በመካሄድ ላይ,
  "Upcoming" · ቀጣይ, e.g. "Upcoming, starts 4 Jan 2027". Date part: "starts
  {date}" · በ{date} ይጀምራል, "started {date}" · በ{date} ተጀምሯል. The date stays in
  English in both languages, e.g. በ4 Jan 2027 ይጀምራል (owner, 19 Dec 2026).

## UI fixes, second review (owner, 19 Dec 2026)

Spec and tickets: `docs/slices/ui-fixes/`. Built (all 10 tickets) in
[PR #16](https://github.com/matiows/HSU-Management/pull/16), merged.

- **Whole system:** a problem seen in one place is fixed everywhere it occurs.
- **Messages:** one set of info, success, warning and error, each with its own
  icon and colour, on the staff site and the student forms. Shown beside the
  button or field; success stays until something changes. No pop-ups.
- **Confirmation:** every important action clearly shows that it worked or
  failed.
- **When the button is gone** (owner, 19 Dec 2026): a popup that closes on
  save shows its message beside the button that opened it ("Add course", or
  that row's "Edit"); a flag or history row that disappears shows its
  message where it was (under the page header for flags, top of Course
  history for rows). Create / delete term show theirs on the page they go to.
- **Dropdowns:** our own design everywhere, phones included; no glass look.
  Built on the package Base UI (`@base-ui/react`); plain white list, chosen row
  light blue and bold with a check mark (owner, 19 Dec 2026).
- **Bars:** the top bar stays fixed on student pages too, and the Apple bounce
  is turned off.
- **Passwords:** every password field has a show / hide icon.
- **Course history:** one "Save results" button at the top right, instead of
  one per row. It always shows, and so does "Save status".
- **Flag boxes:** warning style, "Mark as checked" instead of "Resolve", note
  field hidden until asked for. Real actions are decided in Slices 7 and 8.
- **Profile:** empty fields are hidden, without a list of them. Phone and email
  always show, "Not on file" when empty. Replaces "show all imported Populi
  fields" (Slice 4).
- **Existing form without an email** (ticket 10, owner, 20 Dec 2026): a
  missing email is left out: "Registering as {name}" without a dash, and no
  Email line on the thank-you page.
- **Thank-you Save** (ticket 02, owner, 19 Dec 2026): after saving an edit,
  "Your changes were saved." · "ለውጦችዎ ተቀምጠዋል።" shows beside Edit
  response.
- **Room for dates** (ticket 05, owner, 20 Dec 2026): below 1024px every
  settings section puts its title and description above the fields instead
  of beside them, so fields get the full width (at 768px the panel was only
  182px, too narrow for a whole date). The term page's Registration and
  Details panels are wider (512px instead of 448px), so Opens / Closes fit on
  one line on computers; where there is no room the time goes under the date.
- **On hold** (ticket 09, owner, 20 Dec 2026): a scholarship claim box says
  the registration is on hold exactly when no receipt came with it, matching
  what the student was told ("stays on hold until you pay"). With a receipt:
  "Receipt uploaded, waiting for review" and "Not on hold: they paid".
- **Order:** these fixes are built before the Term dates slice.

## Next term opens automatically (owner, 26 Dec 2026)

Spec and tickets: `docs/slices/auto-opening/`. All three tickets are built (26
Dec 2026): 01 the opening times and the staff pages, 02 what students see (the
opening date while their form is closed, and when the term starts), 03 no
surprises (Admins are asked first, a shorter Terms tab, students who are already
registered).

Why: the registration link may be shared early, and it shouldn't lead to a
closed form because nobody scheduled the next term.

- **New students:** the next term opens at 12:00 AM the day after the current
  term's halfway day (Spring 1 2027 closes 1 Feb → Spring 3 opens 2 Feb).
- **Existing students:** it opens at 12:00 AM one week before the term starts
  (Spring 3 2027 starts 1 Mar → 22 Feb). The current term is still running
  then, so some register before their result is known; the result-conflict
  warning covers a result that doesn't fit.
- Until then, existing students see the date their registration opens, plus
  the support contacts.
- Both forms always show when the term starts, also with one open term.
- Both forms still close at the term's halfway day.
- Spring 1 2027 is opened by an Admin; automatic opening starts with Spring 3
  2027. (First planned for when Payments is ready; the owner had it opened on
  26 Dec 2026, before that.)
- "Open now" and "Close now" act on both forms. A term closed by hand doesn't
  open again by itself.
- Closing a term early doesn't move the next term's opening: it stays the day
  after the halfway day.
- Automatic times follow when the dates they depend on change. Times an Admin
  set by hand stay as they are.
- An Admin can turn automatic opening off for a term. It is off for Spring 1
  2027 and earlier, so nothing opens when this is deployed.
- New students also see the opening date when their form is closed and an
  opening is planned.
- Built before Payments (owner's choice).
- Set while building ticket 01 (26 Dec 2026, for the owner to confirm):
  - A closing time picked by an Admin must be after each form's opening time,
    automatic ones too.
  - With no term before it, a term doesn't open by itself for either form; the
    term page says why.
  - A term that hasn't opened by itself yet can lose its last course (it then
    just doesn't open); one that is open or scheduled by an Admin can't.
  - While a term is open for one form only, its page shows both "Open now" and
    "Close now".
- The closed message with an opening planned (wording approved by the owner,
  26 Dec 2026), followed by the usual "If you need help" sentence and the
  contacts: "Registration for {term} opens on {date}." · "የ{term} ምዝገባ በ{date}
  ይከፈታል።", e.g. "የ2026-2027: Spring 3 (3-4/2027) ምዝገባ በ22 Feb 2027 ይከፈታል።"
  - Each form uses its own opening time. The date is the day in Addis Ababa,
    without the time, also when an Admin set another time than 12:00 AM.
  - It names the term that opens soonest for that form, and only one the
    student could register for: with the starter course (New form), or with a
    course card for them and not one they are registered in already (Existing
    form). When there is none, the usual closed message shows.
  - "Finished", "already registered" and "none of your courses is running" stay
    as they were. (Ticket 03 below: already registered in the term that opens
    next.)
- Set while building ticket 02 (26 Dec 2026, for the owner to confirm):
  - A New form that closes while the student is filling it in says the same
    when they press Submit.
  - On the thank-you pages the start date shows under the term in the summary,
    also with several terms open and after the edit link has ended. Once the
    term is over it goes, because "Current" would then be wrong.
- **No surprises** (owner, 26 Dec 2026; ticket 03): no save opens registration
  by its automatic time, and no save moves another term's automatic opening,
  unless the Admin has confirmed it.
  - New term, a term's details, its schedule and Delete ask one question. It
    names each affected term, for which students, with its old and new date, and
    says so when a term opens or closes as soon as it is saved, or no longer
    opens by itself. The closing date and terms open at the same time are part
    of the same question. Cancel saves nothing and keeps what was entered.
  - Nothing is asked when no opening changes: times set by an Admin, automatic
    opening off, terms past their halfway day. "Open now" and an opening time
    picked by hand ask nothing new.
  - Unticking "Open automatically" while a term is open by itself closes it as
    soon as it is saved, so that asks first too (owner, 26 Dec 2026), and so
    does clearing an opening time when the automatic one is still to come.
    "Close now" stays one click.
  - The Terms tab shows only the opening dates, e.g. "New 2 Feb 2027 · Existing
    22 Feb 2027"; times and the closing date are on the term's page.
  - No term open for existing students, and already registered in one that is
    going to open for them: "You're already registered for {term} ({course})." ·
    "ለ{term} አስቀድመው ተመዝግበዋል ({course})።" with the support contacts (wording
    confirmed by the owner, 26 Dec 2026).
- Set while building ticket 03 (26 Dec 2026, for the owner to confirm):
  - The Admin confirms what they read. When the save would do something else by
    then (another Admin changed a term, or the opening day has come), that is
    asked first.
  - A term's own opening moving to a later day is no reason to ask by itself; it
    is listed when something else is asked. A new term that opens later isn't
    mentioned either.
  - A term that is open both before and after the save isn't asked about: only
    its opening date in the past differs, and students notice nothing.
  - New dates that take a term from open back to closed until its new opening day
    ask first, also when the closing date stays.
  - Clearing the closing time after "Close now" asks when the term then opens
    again by itself.
  - The Terms tab says "Opens 20 Jan 2027" when both forms open on the same day,
    and "New open · Existing closed" when only one form is open or going to open.
    On tablets (below 1024px) the list uses the phone layout.
  - Already registered in several such terms: the one that opens first is named.

## Payments, Slice 7 (owner, 26 Dec 2026)

Spec and tickets: `docs/slices/slice-7/`. Adds to **Payment** above.

- **Telling the student:** when a receipt is approved or declined, the site
  writes the message (Amharic; a decline has the payment link, and the reason if it
  is a ready one).
  Staff copy it or open it in their email app and send it themselves. No email
  service in V1; the Telegram bot (Slice 10) can send it later.
- **"I already have a scholarship", none found:** from the "Scholarship claims"
  box the Admin sends a payment link. The registration stays and waits for
  payment; it isn't cancelled.
- **Never paid:** a "Not paid" list, oldest first. Staff send the payment link
  again or cancel the registration with a reason. Cancelling removes it, as when
  the student cancels, so the course no longer counts as taken; History keeps
  who, when and why. Nothing is cancelled automatically. (Why it matters: the
  Existing form counts every registration as a course taken, paid or not.)
- **Paid too little:** Decline with a ready reason ("The amount is less than the
  fee"). The message asks for the missing amount and a receipt for it through
  the same link. The earlier receipt stays visible beside the new one; staff add
  them up and approve when they cover the fee. The site records no amounts. The
  student's pages show nothing extra for this (no missing amount); staff sort that
  out with the student outside the site.
- **Reasons for a decline stay off the student's pages:** those only say that the
  receipt wasn't accepted. The message includes a ready reason, because those were
  written for students. Staff's own words are internal ("Only staff see this") and
  never go into the message, because staff might write something a student shouldn't
  read.
- **Scholarship still open:** the receipt page tells staff, and only them, when the
  student applied or says they have one, so they can hold the message back.
- **Declined by mistake:** "Back to review" puts the receipt back in the list, for
  everyone who reviews payments, until the student sends a new one.
- **Undo approval:** Admin and Super Admin only, with a reason. The receipt goes
  back to the review list and the student's status returns to what it was,
  unless someone changed it since. History keeps both. Assistants approve and
  decline but can't undo. Nothing extra when the student was already told that the
  payment is confirmed; the Admin handles it.
- **Payment link:** one personal link per registration, showing name, term,
  course and amount. It works until a receipt is approved or the registration is
  cancelled, also after a decline and after registration has closed; after that
  it says so and takes no uploads.
- **Enrolling on HSU:** a list per term of everyone not enrolled yet, with the
  payment state beside each name, and an "Enrolled on HSU" tick (several at
  once). Staff can and should enroll and tick students who haven't paid yet,
  because payment may take time. The site only stores the tick; nothing changes
  on HSU. It has its own page in the menu, "HSU enrollment", not a filter in the
  Student directory. It opens on the running term until its halfway day, then on the
  next term; staff can pick any term. A line says when students still wait in the
  term right before that one, never for older terms. Once a student is ticked, staff get a ready message to tell
  them.
- **Cancelling a student who is enrolled on HSU** (never paid): allowed, with a
  warning: "This student is enrolled on HSU. Remove them there too." Refused
  only when the course already has a pass or fail, because cancelling would
  erase that result.
- **Telling a cancelled student:** after cancelling, staff get a ready message (message 6).
  The reason staff wrote isn't in it.
- **Finished but never paid:** stays in "Not paid" until they pay, marked as finished.
  They can't be cancelled, because that would erase the result.
- **Wrong course or term:** all staff, Teachers too, can change it on the student's page
  (ticket 08), to any course of a term that isn't over, also when its registration has
  closed. The receipt and payment stay. Not once the course has a pass or fail. The
  "Enrolled on HSU" tick is removed, with a reminder to take them out of the old course
  there. Staff get no message to send; they tell the student themselves.
- **Fake or test registrations:** staff cancel them like any other. An Admin or
  Super Admin can tick "Also delete this student" in the same popup, offered only
  for someone from the New form with no other course and no approved payment.
  Assistants can cancel but not delete a student.
- **Who ticks "Enrolled on HSU":** Teacher, Admin and Super Admin tick and
  untick, the same as results and status. Assistants see it but can't change it.

- **Reused receipt:** when a receipt is exactly the same file as an earlier one,
  the reviewer sees "This receipt was already used" with that student's name and
  term, and still decides. Students notice nothing. A new screenshot of the same
  payment isn't caught. (Receipts uploaded since 26 Dec 2026, before this is
  built, need their fingerprint worked out afterwards.)

- **Payment review page:** opens on a list, oldest first, with three tabs: To
  review, Not paid, Reviewed. A row shows the student, term, course and how long
  it has waited. Opening one shows the receipt large beside the amount due and
  earlier receipts, with Approve, Approve & next, Decline and Decline & next.

**Set while building ticket 01** (26 Dec 2026, for the owner to confirm)

- **"Approve & next"** opens the next one in line after the receipt just
  approved, and goes back to skipped ones only at the end. So a bad receipt that
  can't be declined yet doesn't come back after every approval.
- **The receipt has to be seen first** (owner, 26 Dec 2026), instead of an "Are you
  sure?" popup. The review buttons are off until then:
  - a picture: until it has loaded, was opened in a new tab, or the maximum wait
    is over, whichever comes first. The wait is 10 seconds (set while building,
    for the owner to confirm), also when the picture can't be shown;
  - a PDF: until it was opened in a new tab, then a small 5 to 1 counter on the
    buttons. The page can't see whether another tab has finished loading.
  A wrong approval can't be reversed on the site before ticket 06.
- **The amount changed meanwhile:** if the student changes their registration while
  a reviewer has the receipt open and the amount due is different, Approve is
  refused, with the new amount, so staff check again.
- **Student edits or cancels at the same moment as an approval:** whichever comes
  first counts. After the approval, the student's edit or cancel is refused like
  any ended edit link.
- **PDF receipts** open in a new tab, not on the page. A receipt's address stops
  working after 5 minutes; opening it again from the page makes a new one.
- **Thank-you page once approved, with more than a receipt:** the confirmed
  sentence, then "Your scholarship application was received." or "We'll check your
  scholarship." The second one stays after an Admin marked the claim as checked,
  as it did before.
- **Teachers** see the payment state on the student page, but not the receipt.

**Set while building ticket 02** (26 Dec 2026, for the owner to confirm)

- **"Mark as checked" is refused for a claim without a receipt**, also on the
  server: it would close the box while the registration stays on hold for ever.
- **The message appears at the top of the student's page** after "Send payment
  link" and stays through a reload. Once the Admin leaves the page, no
  button opens it again; "Not paid" (ticket 05) has message 3 for them. Each language keeps its own
  edits; a reload starts from the ready text.
- **A registration covered by a scholarship** (not possible before Slice 8): the
  payment page takes no receipt and says only "Your registration was received. A
  short summary is below." It never mentions a scholarship or a payment.
- **After the link was sent**, the student's thank-you page no longer says "We'll
  check your scholarship", also not once the receipt is approved: the claim was
  answered.
- **The student's 48-hour edit link keeps working** while the payment link is out.
  A changed term shows on the payment page with its amount. If a receipt came in
  meanwhile, a second one from the edit form is refused with "That choice is no
  longer available. Please choose again." (the closest approved text).
- **Links in messages** always use the live address, also from a preview.

**Set while building ticket 03** (26 Dec 2026, for the owner to confirm)

- **The amount changed meanwhile:** Decline is refused then too, as Approve is.
- **Staff's own words** can be 500 characters long. All staff, Teachers included, can
  read the reason of a decline in the student's change history.
- **"Back to review"** asks nothing first: declining again undoes it. It also works
  after the student ticked "I already have a scholarship" or an Admin sent the
  payment link; the claim itself stays as it is. Once a receipt waits again, its page
  keeps saying that the student was told it wasn't accepted.
- **Every "Copy message" or "Open in email app" counts as told**, with one line in the
  student's change history each time. The site can't know whether it was really sent.
  If the site can't note it, the message can still be sent and staff read that.
- **"Not told yet" shows only while there is something to tell.** A declined receipt
  that nobody told the student about shows nothing once they sent a new one.
- **A new decline or approval of the same receipt** starts at "Not told yet" again.
- **After a decline, "We'll check your scholarship." goes** if an Admin had already
  checked the claim; while the claim is open it stays.
- **On the 48-hour edit link after a decline** the student can change the term or
  course without sending a receipt there; the new receipt goes through the payment
  page. If the receipt is declined at the very moment they untick the scholarship, they
  read "That choice is no longer available. Please choose again." (the closest approved
  text).

**Set while building ticket 04** (26 Dec 2026, for the owner to confirm)

- **Subject of message 5** (no approved text yet): "{course} · St. Philip College", in both
  languages, with the course name in the language of the message.
- **No next term on the site:** the page stays on the last term there is.
- **"Mark as enrolled" and "Mark as not enrolled" ask nothing first**: the other button
  undoes it.
- **All or none:** if one of the ticked students can't be marked (a colleague was first, the
  course got a result, the student changed course or term, or cancelled), nobody is, and
  staff read who and why. The others stay ticked.
- **A course with a pass or fail** keeps its mark: it can't be set or taken away any more, and
  no message is offered. The student page shows no HSU line for past courses, nor for a
  finished course that nobody marked.
- **"Enrolled" shows the last marked first.**
- **"New to HSU"** also stays for a New-form student whose earlier course was never marked
  and has no result: nothing says they have an account by then.
- **After unticking within the 48 hours**, the Existing form's edit link opens again only while
  the term is still open for existing students, as before.

**Set while building ticket 05** (26 Dec 2026, for the owner to confirm)

- **How long somebody has waited** in "Not paid" counts from the last decline, or from when
  the payment link was last sent. A reminder doesn't start it again.
- **"Not told yet"** there: after a decline it is about that decline; after a payment link it
  shows the last message of any kind that asked them to pay (3, 4 or 2).
- **"Cancel registration" on the student page** is on every course that was registered through a
  form and has no pass or fail. When a receipt waits or the payment was approved, the popup only
  says why it can't be cancelled.
- **Also refused:** when the student already sent late work for that course (Slice 9 can change
  this). A registration covered by a scholarship can be cancelled; the scholarship itself stays.
- **What the popup said is what happens.** If the student was marked as enrolled, applied for a
  scholarship, changed the course or term, or another receipt was declined since the page was
  opened, nothing is cancelled and staff read what changed.
- **The reason** can be 500 characters long. All staff, Teachers included, can read it in the
  student's change history.
- **After cancelling, staff land on the student's page** with message 6. It stays through a reload,
  but once they leave the page no button opens it again. The change history still says whether
  the student was told. Its subject is "{course} · St. Philip College", as for message 5.
- **"Also delete this student"** is also not offered once anything else is on file about them: a
  scholarship, an application, late work or a file. An approved payment counts for ever, also
  when it was undone or its registration was cancelled.
- **"New to HSU"** goes for somebody who was marked as enrolled, was cancelled, and registers
  again: they have an account there by then.

**Set while building ticket 06** (26 Dec 2026, for the owner to confirm)

- **When the student's status stays** after "Undo approval": staff changed it since the approval,
  also when it ended on Active again; another payment of the same student was approved since and
  still is; or the site doesn't know the status from before. The popup says which one it is.
  Otherwise it goes back.
- **Two paid courses, both undone:** newest first, the student is as before both. Oldest first,
  they stay Active with nothing paid (Active is what they were before the second approval), and
  staff set the status by hand.
- **What the popup said is what happens.** If the status was changed since the page was opened,
  nothing is undone and staff read how it is now. The same when the receipt was undone and
  approved again meanwhile.
- **Allowed with a pass or fail**, and for a student who is marked as enrolled on HSU: the result
  and the mark both stay, and the popup doesn't mention them.
- **Not possible** once a newer receipt came in or a scholarship covers the course.
- **The reason** can be 500 characters long, and Teachers can read it too, as for cancelling. The
  change history shows it; it doesn't say what happened to the status.
- **A PDF has to be opened again** before the next decision. A picture is still on the page, so its
  buttons work at once.
- **Told of a decline, then that the payment is confirmed:** after an undo the page no longer says
  that they were told of the decline.

**Set while building ticket 07** (26 Dec 2026, for the owner to confirm)

- **"This receipt was already used"** is at the top of the receipt page, above the receipt, with
  the newest of the earlier ones first. Each says To review, Approved or Declined, as it is now.
  In "To review" the row says "Already used".
- **Only the later receipt is marked,** never the first one. When the first is still waiting, its
  page doesn't say that somebody else sent the same file since.
- **Both warnings stay** after the receipt was approved or declined. "Reviewed" doesn't mark rows.
- **"No past courses on file"** goes away as soon as a second course is on file: staff add a past
  course, or the student registers for another term. It is only on the receipt page, not in the
  lists and not in "HSU enrollment".
- **An iPhone picture** is recognised when the same HEIC picture is sent again. Some phones turn it
  into a JPEG themselves before sending; that file can differ each time, and then nobody is warned.

**Set while building ticket 08** (26 Dec 2026, for the owner to confirm)

- **Another fee in the new term:** who hasn't paid owes the new term's fee, and a receipt that waits
  is compared with it. An approved payment stays approved, with the amount as it was paid. Another
  course in the same term never changes the amount.
- **No reason** has to be written.
- **Where:** "Change course or term" is beside the payment of every course that was registered through
  a form and has no pass or fail. Past courses don't have it: staff delete them and add them again.
- **What is offered:** only courses that a term already has. The popup says that an Admin can add one
  under Terms and courses. A term counts until its last day is over.
- **Also refused:** when the student already sent late work for that course (Slice 9 can change this).
- **What the popup said is what happens.** If the registration was changed, marked as enrolled, paid
  or finished since the page was opened, or the term's fee changed, nothing is changed and staff
  read what is different.
- **The same for whoever still has the old course on screen:** approving or declining a receipt, saving
  a result, and the student's own edit or cancel are refused once, and the page shows the new course.
  The student reads "That choice is no longer available. Please choose again." (words approved
  before).
- **The recorded choice** follows a new course: it is what the Existing form would write for that
  course. For a course that form wouldn't offer: a course taken before is "Retake"; any other is
  "Next course", or "Continue after fail" when the furthest course was failed. A change of only the
  term keeps the choice, so a warning about a late result stays open until staff deal with it.
- **Result conflicts** on the student's other courses are raised, reworded or closed with the change.
  One that staff already checked isn't raised again.
- **The student's own change corrects an open warning too** (owner, 2 Jan 2027). Example: a student is
  registered for Science and Religion as the next course, then gets Failed for Bible Study, so a warning
  appears. With their own link they change to Bible Study: the warning is closed. If it still doesn't
  fit, it names the new course and term. Their own change never raises a new one: the form works out
  the choice from the results as they are at that moment, so nothing came late.
- **A warning marked as checked stays away when the same result is saved again** (owner, 2 Jan 2027),
  e.g. for the whole class in the directory. It comes back only when the result really changes.
- **The student's own 48-hour link** goes on with the new course and term. On the Existing form it can
  only be read when the new term isn't open, as before. On the New form they keep the course that
  staff picked, also when they change the term.
- **"New to HSU"** goes for somebody who was marked as enrolled before the change: they have an
  account there by then.
- **An approval undone:** undone after the change, the amount due is what was paid; undone before the
  change, it is the new term's fee.

**Messages staff send** (texts approved by the owner, 26 Dec 2026)

1. Approved: "ሰላም {name}፣ ለ{course} ({term}) የከፈሉት ክፍያ ተረጋግጧል። እናመሰግናለን።" ·
   "Hello {name}, your payment for {course} ({term}) is confirmed. Thank you."
2. Declined: "ሰላም {name}፣ ለ{course} ({term}) የላኩት የክፍያ ደረሰኝ ተቀባይነት አላገኘም። ምክንያት፦
   {reason} አዲስ የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ {link}" · "Hello {name}, the
   receipt you sent for {course} ({term}) wasn't accepted. Reason: {reason}
   Upload a new receipt screenshot with this link: {link}" (Without a ready reason,
   the sentence "ምክንያት፦ {reason}" · "Reason: {reason}" is left out.)
3. Not paid yet: "ሰላም {name}፣ ለ{course} ({term}) ተመዝግበዋል፣ ክፍያዎ ግን ገና አልደረሰንም።
   {amount} ብር ከፍለው የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ {link}" · "Hello {name},
   you're registered for {course} ({term}), but we haven't received your payment
   yet. Pay {amount} birr and upload a receipt screenshot with this link: {link}"
4. No scholarship found: "ሰላም {name}፣ ለ{course} ({term}) ስኮላርሺፕ እንዳለዎት ገልጸዋል፣
   ነገር ግን በመዝገባችን ላይ አላገኘነውም። ምዝገባዎ እንዲቀጥል {amount} ብር ከፍለው የደረሰኝ screenshot በዚህ
   ሊንክ ይጫኑ፦ {link} ስህተት ከመሰለዎት ያነጋግሩን።" · "Hello {name}, you told us you have a
   scholarship for {course} ({term}), but we couldn't find it in our records. To
   continue your registration, pay {amount} birr and upload a receipt screenshot
   with this link: {link} If you think this is a mistake, contact us."

5. Enrolled on HSU (approved by the owner, 26 Dec 2026): "ሰላም {name}፣ ለ{course} ({term})
   በHSU ተመዝግበዋል። ኮርሱ በ{date} ይጀምራል። ኮርሱን ለማግኘት በዚህ ሊንክ ይግቡ፦
   https://learn.holysophia.net" · "Hello {name}, you're enrolled in {course} ({term}) on
   HSU. The course starts on {date}. Sign in here to find it:
   https://learn.holysophia.net" (Without the date sentence once the term has started.)
   For students new to HSU (approved by the owner, 26 Dec 2026) this comes after the date
   sentence, instead of the sentence before the link: "HSU username-ዎን፣ እንዲሁም password
   የሚፈጥሩበትን ሊንክ በኢሜይል ልኮልዎታል። እባክዎ ኢሜይልዎን ይመልከቱ፣ spam ውስጥም ይፈልጉ። ከዚያ ኮርሱን ለማግኘት
   በዚህ ሊንክ ይግቡ፦" · "HSU has emailed you your username and a link to create your password.
   Please check your email, including the spam folder. Then sign in here to find your
   course:"
6. Registration cancelled by staff (approved by the owner, 26 Dec 2026), never with the
   reason: "ሰላም {name}፣ ለ{course} ({term}) ያደረጉት ምዝገባ ተሰርዟል። ጥያቄ ካለዎት ያነጋግሩን።" · "Hello
   {name}, your registration for {course} ({term}) has been cancelled. If you have any
   questions, contact us."

Ready reasons for a decline (staff can also write their own):

- "የተከፈለው መጠን ከኮርሱ ክፍያ ያነሰ ነው። የቀረውን ከፍለው የዚያን ደረሰኝ ይጫኑ።" · "The amount is
  less than the fee. Pay the rest and upload that receipt."
- "ደረሰኙ በግልጽ አይነበብም።" · "The receipt can't be read clearly."
- "የተጫነው ፋይል የክፍያ ደረሰኝ አይደለም።" · "The file isn't a payment receipt."
- "ክፍያው ወደ ሂሳባችን አልገባም።" · "The payment hasn't reached our account."

## Scholarships, Slice 8 (owner, 26 Dec 2026)

Spec and tickets: `docs/slices/slice-8/`. Adds to **Scholarships** above.

- **Given directly:** Admins give a scholarship without an application, from a
  claim ("I already have a scholarship") or on any student's page, with the course
  and a short note. The registration goes ahead at once. This is how students who
  had one before this site get it.
- **Separate form after V1:** in V1 students apply inside the two registration
  forms, or an Admin gives it directly. (Changes "a standalone scholarship form also
  exists".)
- **Applied and sent a receipt:** the Admin sees "This student already sent a
  receipt" and decides. Approved: the scholarship covers the course, and the money
  is given back outside the site. Declined: the receipt is the payment and the
  student isn't asked to pay again.
- **Ending one** stops it for later courses. A course already covered stays covered.
  Given by mistake: "Undo", at any time (owner, 29 Dec 2026; before: only until that
  term starts, but students can register after that day). The application is in "To
  review" again, not declined, and the Admin decides again.
- **Repeating a course:** the form doesn't change. The student ticks "I already have
  a scholarship"; the claim warns the Admin that this is a repeat, and the Admin
  decides.
- **Staff change the course or term** of a covered course (owner, 29 Dec 2026): it stays
  covered, whoever on the staff makes the change, also when the new course is one the
  student already took.
- **Next course:** the form doesn't change. The student ticks "I already have a
  scholarship"; on Submit the site finds it and covers the course at once. If they
  forgot the tick and paid, the Admin sees a warning.
- **The thank-you page never changes because of a scholarship.** It would tell
  anyone who picks that student's name, because there is no sign-in. The same goes
  for every student page.
- **Covered by itself:** those students are listed under "Covered automatically",
  marked "Not told yet", and staff send the ready message.
- **Approve and Decline only,** no Archive. Decided applications stay under
  "Reviewed".

**Before tickets 02 to 05** (owner, 29 Dec 2026)

- **Declined by mistake:** a declined application has "Back to review" for Admins, as a declined
  receipt has. Also when the student sent a receipt since: the Admin sees it, and if they then
  approve, the money is given back outside the site.
- **No ready message** when a scholarship is given for a course the student hasn't registered for
  yet, and none when a scholarship is ended. Message 4 is only for a course they are registered for.
- **"Give scholarship" while an application for that course waits:** the Admin is sent to the
  application and decides there.
- **Undo** is a button that is always there, not a message that disappears. It warns when the student
  was already told, and when. A later course that the scholarship moved on to is undone first.

**Set while building ticket 01** (29 Dec 2026, for the owner to confirm)

- **The list:** an application and a claim are each one row, "Application" or "Says they have one".
  A registration that had both would be there twice, once for each.
- **Approve is one click,** as for a receipt, without a popup. If anything changed since the page was
  opened (course, receipt, payment, another scholarship), nothing is approved and the Admin reads
  what is different; the next click counts.
- **A student who already has a scholarship** can still be approved for this course. The page says so
  first, and they keep one scholarship: the same one covers this course too, so ending it later ends
  all of it.
- **Money that came in:** the page of the application, the receipt's page and the popup for
  cancelling all say that it must be given back outside the site. After a declined receipt: "If
  money came in, give it back outside the site."
- **A receipt of a covered course** says "Covered by scholarship" instead of "To review". Its
  approval can't be undone while the scholarship covers the course.
- **A student whose receipt was declined, and who is then covered,** still finds the page that asks
  for a new receipt, because no student page may change. A receipt sent there isn't taken, and the
  page then says that the registration was received, without a reason.
- **Staff cancel a covered course that also has a receipt:** possible, waiting, approved or declined;
  the receipt is deleted too, and the popup says to give the money back first.
- **A claim on a covered course** isn't on hold any more; it can be marked as checked. Approving
  doesn't close it by itself. (Since ticket 03 it does.)
- **The email subject** of message 1 is the course and the college, as for the other messages.

**Set while building ticket 02** (29 Dec 2026, for the owner to confirm)

- **Decline asks first,** in a popup that says what happens to this student: how much they are asked to
  pay, that their receipt is reviewed as the payment, or "Already paid: nothing to ask for." If anything
  changed since the page was opened, also the amount, nothing is declined and the Admin reads what is
  different; the next click counts.
- **The student can't edit or cancel any more once an Admin decided,** also after a decline, in the same
  words as after an approved receipt. "Back to review" gives the link back within its 48 hours.
- **Which message is ready** goes by how the payment stands now: still to pay, message 2; a receipt that
  waits or was approved, message 3. Once the student was told of the decline and the payment went on
  after that, there is no message left here: the payment has its own.
- **"Not told yet" starts again** with every new decline, in "Reviewed", on the application's page and in
  "Not paid". "Not paid" counts the waiting from the last decline, of the receipt or the application.
- **A reminder from "Not paid"** counts as told there, but not as told of the decline.
- **"Not paid" says in its first line** that it also lists students whose application was declined.
- **"Back to review" is refused** when a scholarship covers the course by now. If a receipt came in or the
  course changed since the page was opened, the Admin reads it first; the next click counts.
- **The course changed while the application was declined:** back in "To review" it is for the course the
  student is registered for now.
- **The email subject** of messages 2 and 3 is the course and the college, as for message 1.

**Set while building ticket 03** (30 Dec 2026, for the owner to confirm)

- **A student who has a scholarship** gets no second one, but an Admin can let the same one cover a
  course they are registered for and haven't paid ("Cover with their scholarship"): a repeated course, or
  a forgotten tick. It asks for a note too. Their next course isn't offered: it is covered when they
  register (ticket 04).
- **The popup asks once,** with what happens: a receipt that has to be given back comes first, then the
  course and what the student no longer pays. If anything changed since the page was opened, nothing is
  given and the Admin reads what is different; the next try counts.
- **The note** is up to 500 characters and is only on the student's page, for Admins and Super Admins.
- **Covering a course closes the claim** "I already have a scholarship" of that registration, whoever
  covers it, also by approving an application (before: it stayed open). The student's thank-you page keeps
  saying that the scholarship is being checked, because no student page may change.
- **"Send payment link" for a student who has or had a scholarship** (decided by the owner, 30 Dec 2026): it
  has its own text, because "we couldn't find it" isn't true for them. The same for one that ended and for a
  repeated course, without saying which. One that was undone was never given: then none was found. "ሰላም
  {name}፣ የ{course} ({term}) ክፍያዎ በስኮላርሺፕዎ አይሸፈንም። ምዝገባዎ እንዲቀጥል {amount} ብር ከፍለው የደረሰኝ
  screenshot በዚህ ሊንክ ይጫኑ፦ {link} ስህተት ከመሰለዎት ያነጋግሩን።" · "Hello {name}, your scholarship doesn't
  cover {course} ({term}). To continue your registration, pay {amount} birr and upload a receipt screenshot
  with this link: {link} If you think this is a mistake, contact us."
- **A new student who cancels their registration stays in the directory** when a scholarship was given to
  them meanwhile; without one they are deleted, as before.
- **A scholarship that waits for a course they then register for without the tick** doesn't cover it by
  itself. The section says "They are registered for that course, but it isn't covered yet", and an Admin
  can cover it.
- **The section "Scholarship"** on the student page stands after Course history, so that the order Flags →
  Course history → Status (UI pass, D5) stays. After giving one, the page moves to the message there.
- **The email subject** of message 4 is the course and the college, as for the others.

**Set while building ticket 04** (30 Dec 2026, for the owner to confirm)

- **Every change on the edit link is checked again,** not only another course. A claim is also covered
  then when the student got a scholarship meanwhile. Saving without a change does nothing.
- **Only the term changed:** the course stays covered, also when the scholarship ended since. The full
  fee behind it becomes the new term's, for a move by staff too (before: the old one stayed).
- **From the next course to a repeated one:** the claim from the Submit is open again, so its waiting
  time counts from the Submit.
- **A receipt after all:** when the student sends one, on the edit link or on an older payment link, the
  course isn't covered any more and the receipt waits. Ticking again doesn't cover it either: the claim
  says "Has a scholarship and sent a receipt", and an Admin decides. After a declined receipt the tick
  covers it.
- **A student with no courses on file** can pick any course on the form, and nobody knows which one is
  their next. The site then covers only the course an Admin gave the scholarship for; for another one the
  claim waits for an Admin.
- **A course the site covered, cancelled, and paid and failed since** isn't one that "an Admin gave the
  scholarship for": as a repeat it is a claim.
- **The warning on a receipt** ("This student has a scholarship. Ask an Admin before approving.") also
  shows when they ticked the box, applied, or were given the scholarship after they sent it. It doesn't
  stop anybody from approving. For an Admin it has a link to the student's scholarship.
- **"Covered automatically"** lists what is covered now. A course that was cancelled, paid or covered by an
  Admin leaves it. One that is covered again after an edit is "Not told yet" again.
- **While a message is open, its row stays where it is,** also once it was sent, so that it doesn't jump
  away; closing it moves it down to those who were told.
- **The history of a student** says what the student changed or cancelled on the Existing form, for
  everybody (before: only that they did).

**Set while building ticket 05** (30 Dec 2026, for the owner to confirm)

- **What "Undo" takes back.** On the first course of a scholarship the scholarship goes too, as if it was
  never given, with a next course it only waits for. On a course it went on to, by the site or with "Cover
  with their scholarship", only that course is taken back; the scholarship itself runs until it is ended.
- **A course that was taken back** is covered by the site again when the student changes their registration or
  registers for it anew with the tick, as long as the scholarship runs (decided by the owner, 30 Dec 2026).
  Until then it is a claim. The popup of "Undo" says so: to prevent it, the Admin ends the scholarship too.
- **A scholarship that only waits for a course** can't be undone, only ended: it covers nothing yet.
- **The amount due** after an undo is the full fee of the term the course is in by then. A course that was
  paid before is paid again, with the amount as it was paid, also when it was moved to another term since.
- **An undo asks nobody to pay.** An application or a claim waits for an Admin again; the student joins "Not
  paid" once it is declined or the payment link is sent. Whoever was in "Not paid" before is there again.
- **The student's status** stays as it is when somebody set it since, or when another payment or scholarship
  keeps them Active. The popup says which, as for "Undo approval".
- **Only what the popup said is done.** When something changed since it was opened (the course, the amount,
  the status, the scholarship ended, the student was told), nothing is undone, and the Admin reads what is
  different. The reason they typed is kept.
- **After an undo there is no message to send.** The popup says when the student was already told that the
  course is covered, and by whom; staff tell them themselves that it was a mistake.
- **A student whose scholarship was undone** can be deleted with their registration, like one who never had
  one. One whose scholarship ended stays on file.
- **"Cancel registration"** says "The scholarship itself has ended already." for a covered course once the
  scholarship ended (before: "The scholarship itself stays.").
- **Money that was given back:** when an undo makes a receipt count again, the popup says to decline it, or to
  undo its approval too, if the money was given back already.
- **The reason** is up to 500 characters. All staff who can open the student read it in the change history.

**Confirmed by the owner as built** (30 Dec 2026)

- **A covered course that changes to another one** keeps "Message: 3 Jan by …" as it was: nobody is reminded
  that the student was only told about the old course.
- **Staff cancel a covered course:** the student's status stays, and staff set it by hand. It goes back only
  when the student cancels on their own edit link.
- **After an undo the application's page doesn't say** that the student was told it was approved. The popup of
  "Undo" does, and the change history has the message.

**Messages staff send** (texts approved by the owner, 26 Dec 2026). As for payments:
Amharic first, a switch to English, can be edited before sending.

1. Approved: "ሰላም {name}፣ ለ{course} ({term}) ያቀረቡት የስኮላርሺፕ ማመልከቻ ተቀባይነት
   አግኝቷል። ለዚህ ኮርስ ምንም መክፈል አይጠበቅብዎትም። እንኳን ደስ አለዎት።" · "Hello {name},
   your scholarship application for {course} ({term}) was approved. You don't have
   to pay anything for this course. Congratulations."
2. Declined, not paid yet: "ሰላም {name}፣ ለ{course} ({term}) ያቀረቡት የስኮላርሺፕ ማመልከቻ
   በዚህ ጊዜ ተቀባይነት አላገኘም። ምዝገባዎ እንዲቀጥል {amount} ብር ከፍለው የደረሰኝ screenshot
   በዚህ ሊንክ ይጫኑ፦ {link}" · "Hello {name}, your scholarship application for
   {course} ({term}) wasn't approved this time. To keep your registration, pay
   {amount} birr and upload the receipt screenshot with this link: {link}"
3. Declined, receipt already sent: "ሰላም {name}፣ ለ{course} ({term}) ያቀረቡት
   የስኮላርሺፕ ማመልከቻ በዚህ ጊዜ ተቀባይነት አላገኘም። አስቀድመው የላኩት ደረሰኝ እንደ ክፍያዎ
   ይገመገማል፣ እንደገና መክፈል አያስፈልግዎትም።" · "Hello {name}, your scholarship
   application for {course} ({term}) wasn't approved this time. The receipt you
   already sent will be reviewed as your payment, so you don't need to pay again."
4. Covered (given directly, or the next course): "ሰላም {name}፣ የ{course} ({term})
   ክፍያዎ በስኮላርሺፕዎ ተሸፍኗል። ለዚህ ኮርስ ምንም መክፈል አይጠበቅብዎትም።" · "Hello
   {name}, your scholarship covers {course} ({term}). You don't have to pay anything
   for this course."
