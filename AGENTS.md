# HSU Management — notes for agents and developers

Registration, payment, scholarship and late-submission system for HSU's
Amharic diploma courses. It sits on top of HSU's existing systems (Populi,
learn.holysophia.net) without any API access to them; it never enrolls
students on HSU.

Read `docs/setup.md` before touching the database or deploying.

## Working rules

- **Do not assume product behaviour.** If something isn't decided, ask the
  owner, including small things.
- Develop and test against the **local** Supabase copy only. Production is
  HSU's Project on Supabase; nothing writes to it without the owner's yes.
- Database changes are Prisma migration files only. Production pushes need the
  owner's consent.
- Browsers never talk to the database; the Next.js server does, and checks roles.
- Secrets live in gitignored `.env*` files and Vercel settings only.
- `/.research/` holds real student data and HSU page captures. It is
  gitignored; never commit it.

## Stack

Node 26 · Next.js 15 (App Router, TypeScript, Tailwind) · Prisma 6 · Supabase
Postgres + Storage · Vercel (`fra1`) · GitHub `matiows/HSU-Management` ·
Vitest + Playwright, run by GitHub Actions.

## How work is done

V1 is built slice by slice (`docs/v1-plan.md`): open questions → owner
answers → acceptance checklist → owner approves → tests from the checklist →
build until green → evidence (test output, screenshots) → pull request; the
owner merges. Production database changes only with the owner's yes.

Every staff change goes through `auditedChange()` (`src/lib/audit.ts`).
Student-facing text lives in `src/i18n/am.ts` and `src/i18n/en.ts` only.

## Domain words

- **Term:** Populi-style label, e.g. `2026-2027: Fall 3 (11-12/2026)`.
- **Course:** catalog subject. `HMA-ETHM-501` መጽሐፍ ቅዱስ ጥናት (Bible Study) →
  `HMA-ETHM-502` ሳይንስ እና ሃይማኖት (Science and Religion) →
  `HMA-ETHM-503` ዕቅበተ እምነት (Apologetics).
- **TermCourse:** a course in a specific term (don't call it an "offering").
- **Registration:** one student, one course, one term.

## Decided product rules (summary)

- Student site: Amharic default, English toggle. Staff site: English.
- Two student forms (New, Existing). Existing students find themselves by
  searching name / email / phone and clicking their name; no student login.
- Steps: basic info → course & payment → scholarship questions (only if they
  ticked "consider me", after a confirm popup) → review & submit.
- Fee 1600 (admin-editable). Receipt counts only after staff approve it.
- Scholarship grants are per course, can be partial %, active until revoked;
  auto-apply when moving to the next course, never on a retake (staff review).
- Pass/fail and status are set manually by staff. Late results never change a
  registration automatically; they raise a staff flag.
- Roles: Teacher, Assistant, Admin, Super Admin (fixed). Terms: Admin+.
  Results/status: Teacher+. Payments: Assistant, Admin+. Scholarships: Admin+.
  CSV import: Admin+. Super Admin creates staff with a temporary password that
  must be changed at first login.
- Late submissions: course + week 1–8 + type, one "why late" question, PDF and
  images on site; audio/video via a Telegram username shown in the form.
- Student Telegram bot: notify + website links only; site works without it.

The full decision record is the interactive map canvas in the Cursor project
(`hsu-system-map.canvas.tsx`).
