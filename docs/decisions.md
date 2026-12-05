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

## Student forms

- Two forms: New and Existing. Exact field lists and wording: owner sends them.
- New form has 4 sections. Flow for both:
  1. Basic info (Existing: search, click your name, optional feedback first)
  2. Course & payment: choose course; pay and/or tick "consider me for
     scholarship" (soft confirm popup)
  3. Scholarship questions, only if ticked (required then; receipt optional)
  4. Final review and submit (jump here from step 2 if not ticked)
- Existing students: search by name / email / phone, click name, continue. No
  extra confirm; wrong person means search again. No student login (OTP only
  later, if wrong-person picks become a problem). If not found: show support
  contacts (email, phone, Telegram).
- Course choice rules: new → Bible Study; passed → next course; failed on the
  site → two choices with descriptions (retake, or continue to next); pass/fail
  not set yet → hide that branch, allow previous and/or next.
- Existing students have an "I have sponsorship" checkbox (New students don't
  see it). Ticking it with no active grant on file still submits and raises a
  staff flag.
- Late pass/fail entered after registration never changes the registration
  automatically; it raises a staff conflict flag.
- Pass/fail and graduation status are set manually by staff.
- The site never enrolls anyone on HSU; teachers do that later.
- Saving half-finished forms: parked.

## Payment

- Fee 1600 (Admin-editable) plus a short "why we charge" note.
- One receipt per registration. Payment links open the payment form with
  student / term / course / amount already filled; student picks one of 2–3
  banks (that bank's details shown) and uploads the receipt.
- Counts as paid only after staff **Approve** the receipt, or when a
  scholarship covers the full amount due.
- A student waiting on a scholarship decision can submit without a receipt.
- Bad receipt → same payment form, new upload; history kept.
- Partial scholarship → remainder payment link sent automatically (site +
  Telegram).
- Fee breakdown (full / % / due) shown only to students who have a scholarship.
- Staff actions: Approve, Approve & next, Decline (with message), Decline &
  next, Send payment form, Grant sponsorship / send scholarship form.
- Real bank accounts: owner provides at implementation.

## Scholarships

- A grant = student + course + %; active until revoked.
- Active grant auto-applies when moving to the **next** course. Never on a
  retake / repeat of a failed course: staff must review (flag).
- Form: 2 short structured questions + 3 short paragraphs (wording later).
- Inside registration it's the conditional step 3 above. A standalone
  scholarship form also exists (anytime / staff-sent links), following the same
  course rules from the student's latest registration.
- Which course they can apply for: New → Bible Study; passed → next; failed →
  failed course or next; result not set → previous and/or next.
- Approve and Decline each have a default message; staff can edit it for that
  one send without changing the saved default. Archive is silent.
- Review: Admin + Super Admin only; reviewers can see archives.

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
- Fixed roles: Teacher, Assistant, Admin, Super Admin.
  - Terms and courses: Admin, Super Admin
  - Pass/fail and student status: Teacher, Admin, Super Admin
  - Payment review: Assistant, Admin, Super Admin
  - Scholarship review: Admin, Super Admin
  - CSV import: Admin, Super Admin
- Staff site is English only. Main address (`/`) is the staff sign-in page.
- Every staff change is recorded in the audit history (who, when, what, before,
  after). Student submissions are their own records, not audit entries.

## CSV import

- Template columns: name, phone, email, status, last course, last term, last
  result, optional scholarship course and %.
- Duplicates matched by phone / email → update the existing student, after a
  review summary (new vs update) shown before saving.
- Statuses: active, graduated, not active, withdrawal submitted, prospective,
  deferred. Use the CSV status if given, else prospective.

## Files

- V1: private Supabase Storage, staff access only through the staff site.
  Google Drive sync later (the site keeps its own file index).
- Folder: `HSU/{term}/{course}/{type}/`.
- File name: `FirstName_LastName_TermShort_CourseCode_Type_YYYYMMDD-HHMMSS.ext`.

## Language and look

- Student pages: Amharic default, English switch; the browser remembers the
  choice; `?lang=en` opens a link in English. No student home page; students
  arrive by direct links (`/register/new`, `/register/existing`,
  `/scholarship`, `/late-submission`).
- Font: Noto Sans Ethiopic. HSU logo and colours: owner sends the files.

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
