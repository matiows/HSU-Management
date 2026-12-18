# V1 plan: slices

Target: **all 12 slices** live in **late December 2026**, before the January
term.

V1 is built in slices. Each slice is a small, complete piece the owner can try
on their own, shipped with automated tests that prove it works.

## How every slice runs

Details and the prompts to paste are in `docs/workflow.md`. One fresh chat per
step; never one long chat for a whole slice.

1. **Grill.** The agent interviews the owner until nothing in the slice is
   undecided. Nothing is guessed.
2. **Spec and tickets.** Written to `docs/slices/slice-N/`; the owner approves
   them once. Each ticket is a thin end-to-end piece that fits one chat.
3. **Build, one ticket per chat.** Tests first, then code, until green.
4. **Close.** A few screenshots, Status updated below.
5. **Ship.** Each slice is a branch and pull request. GitHub runs the tests; the
   owner merges, which deploys to production. Database changes are applied to
   production only after the owner's yes, before the code that needs them.

### Tests

- **Rule tests:** pure logic (fee and scholarship math, course choice rules,
  term labels, file names, CSV parsing, role permissions).
- **Database tests:** real form submissions and staff actions against the local
  Supabase copy.
- **Browser tests:** each slice's main flow in a real browser, both languages
  where relevant.

All tests run on every push and refuse to run against any database that isn't
on `127.0.0.1` / `localhost`.

## Status (update after every slice)

- **Done:** Slice 0, merged in [PR #1](https://github.com/matiows/HSU-Management/pull/1)
  and live. Production has migrations `init`, `lock_down_public_access`,
  `audit_history`.
- **Done:** Slice 1, staff login and roles, merged in
  [PR #2](https://github.com/matiows/HSU-Management/pull/2). Production has
  migrations `staff_sign_in` and `sign_in_limit` and the owner's Super Admin
  (`matiowsgebremeskell@gmail.com`, "Matiows"). The site moved to a new
  Vercel project: https://st-philip-college.vercel.app.
- **Done:** Slice 2, terms, courses and settings, merged in
  [PR #5](https://github.com/matiows/HSU-Management/pull/5). Production has
  migration `terms_courses_settings` (applied with the owner's yes on
  11 Dec 2026, before the merge) and the three courses.
- **Done (outside the slice plan):** 117 students from the Populi PDF
  (phones confirmed) loaded into production on 17 Dec 2026 with the owner's
  yes, after migration `student_profile_fields`. Loaded by a one-off script;
  one audit entry records the load.
- **Parked:** Slice 3, CSV import, until after V1 (owner's decision, 17 Dec
  2026). Results and status are entered by hand in the student directory
  (Slice 4).
- **Next:** Slice 4, student directory (build tickets). Slice 5 Track A and
  Track B are both grilled — approve specs/tickets then build (Track A 01–04,
  then Track B 05–08 in order). See `docs/slices/slice-5/`. Slices 4–11 stay
  in scope for January.
- **Waiting on the owner:** approve Slice 6 spec + tickets
  (`docs/slices/slice-6/`); approve Slice 5 Track A + Track B specs/tickets;
  Existing / late wording as those slices start; Populi CSV export sample
  (Slice 3). Bank accounts and contacts are entered by an Admin on the live
  site (Terms and courses → Payment / Contacts). Owner may tweak New-form /
  scholarship i18n in testing.

## Site layout

- Main address (`/`) is the staff sign-in page (Teacher, Assistant, Admin,
  Super Admin). Staff pages are English only.
- Students have no home page; they arrive through direct form links.
- Student pages are Amharic by default with an English switch; the browser
  remembers the choice, and `?lang=en` opens a link in English.
- Student font: Noto Sans Ethiopic. Branded **St. Philip College** under Holy
  Sophia University; navy and gold from the HSU logo (details in
  `docs/decisions.md`).
- Staff pages are a dashboard: full-width navy bar with a gold bottom line
  (college name and seal on the left, account menu on the right), left
  sidebar below it (Home plus the role's sections), content in a white panel. New staff pages use `PageHeader` / `SettingsSection`
  (`src/components/page-header.tsx`) and the 13px type scale.

## Slices

- [x] **0. Foundation:** test tooling, GitHub test runs, seed script, audit
  history table, page layout with Amharic/English switch.
- [x] **1. Staff login and roles:** Super Admin creates staff with a temporary
  password; forced change at first sign-in; four roles enforced on every page.
- [x] **2. Terms, courses and settings (Admin+):** one "Terms and courses"
  section with tabs Terms, Courses, Payment, Contacts. Course catalog (add,
  edit, reorder, retire), Populi-format terms with a fee per term, courses per
  term, open/close now or on a schedule (Addis Ababa time), bank accounts,
  "why we charge" note, contacts.
- [ ] **3. CSV import (Admin+): PARKED until after V1.** Template, upload, review
  summary (new vs update), last course / term / result / status / scholarship.
- [ ] **4. Student directory (staff):** search, history, pass/fail and status
  (Teacher+), recorded in audit history.
- [ ] **5. New student form:** Amharic and English. **Split (17 Dec 2026):**
  - **Track A (grilled — spec + tickets ready):** basic info → course/term →
    submit → thank-you (token edit/cancel). Starter = first active catalog
    course. No receipt, no scholarship step. See `docs/slices/slice-5/spec.md`.
  - **Track B (grilled — spec + tickets 05–08):** payment + scholarship on the
    same form + private Storage. Spec:
    `docs/slices/slice-5/track-b-spec.md`. Staff review queues still in 7–8.
- [ ] **6. Existing student form:** search and pick self, optional feedback,
  course cards from history, payment, "I already have a scholarship" flag.
  **Grilled (18 Dec 2026): spec + tickets 01–06 in `docs/slices/slice-6/`,
  waiting for the owner's approval.**
- [ ] **7. Payments:** bank choice, private receipt upload with agreed file names,
  prefilled links, re-upload history; staff queue (Approve, Approve & next,
  Decline with message, Decline & next); no double approval. (New-form student
  payment path may be grilled under Slice 5 Track B so Storage and upload are
  ready before or alongside this queue.)
- [ ] **8. Scholarships:** opt-in step with confirm popup, standalone form, Admin
  review, per-course % grants, fee breakdown, carry-over to next course (never a
  retake), remainder payment link. (New-form scholarship step may be grilled
  under Slice 5 Track B; Admin review and grants stay here.)
- [ ] **9. Late submissions:** find self, course + week 1–8 + type, why late,
  PDF/images; Telegram username for audio/video; staff list.
- [ ] **10. Student Telegram bot:** connect link, payment and scholarship
  notifications (Amharic default), website links.
- [ ] **11. Ready to launch:** weekly table backup, keep-awake job, real bank
  details / contacts / wording, go-live checklist.

## After V1 (agreed, parked)

Staff Telegram alerts, finance view, graduation form, Google Drive sync,
saving half-finished forms, automatic receipt reading, retaking any course
(including a passed one), a staff feedback list / report, partial
scholarship grants with fee breakdown and remainder links (V1 grants are
full only).
