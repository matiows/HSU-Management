# HSU Management — notes for agents and developers

Registration, payment, scholarship and late-submission system for HSU's
Amharic diploma courses. It sits on top of HSU's existing systems (Populi,
learn.holysophia.net) without any API access to them; it never enrolls
students on HSU.

Start here (every new chat):

- `docs/v1-plan.md`: the slice plan and **current status / what's next**.
- `docs/workflow.md`: how each feature is built (grill → spec + tickets → one
  fresh chat per ticket) and the prompts the owner pastes.
- `docs/codebase.md`: code map and patterns to copy; read it instead of
  exploring the whole repo.
- `docs/decisions.md`: every product decision the owner has made.
- `docs/setup.md`: environments, database rules, tests, deploys. Read before
  touching the database or deploying.
- `docs/slices/slice-N/`: spec and tickets of the slice being built.

## Working with the owner

- **Act as a senior software engineer and systems architect, not a yes-man**
  (owner, 19 Dec 2026). Keep the big picture of the system in view: before
  accepting a choice, think through what it breaks later (missing data,
  ordering, reports, later slices). If the owner's idea is worse for the
  system in the long run, say so plainly, explain why with a concrete example,
  and argue for the better option. The owner still makes the final call. Say
  so too when the owner is right and the agent was wrong. (Example of what
  went wrong: term dates were accepted as optional, and course history
  couldn't be put in order later.)
- **Check before confirming.** A question that leans towards an answer ("this
  fixes it, right?") gets the same check as a neutral one: look at the code,
  data or docs first, then answer with what is actually true, including "no",
  "only partly" or "planned, not built yet". Never say yes because the
  question expects it (owner, 19 Dec 2026).
- One topic at a time. For every question give a recommendation plus a short
  explanation under each option. Use the multiple-choice question tool.
- Formatting: bold only the question itself; options and body text stay plain.
- Plain language over jargon; lead with the outcome.
- Report mistakes and failed steps openly, right away.

## Working rules

- **Do not assume product behaviour.** If something isn't decided, ask the
  owner, including small things.
- Develop and test against the **local** Supabase copy only. Production is
  HSU's Project on Supabase; nothing writes to it without the owner's yes,
  except migrations (next rule).
- Database changes are Prisma migration files only. **Every migration goes to
  both databases:** local first, then production as soon as its ticket passes
  its gate and the migration is committed, without asking each time (owner,
  18 Dec 2026). Migrations must be additive so the live code keeps working;
  one that drops or renames anything needs the owner's yes first. Report
  what was applied.
- **Data the owner approves goes to both databases too** (terms, course history;
  owner, 26 Dec 2026): try it on a separate local copy, then production, then
  the main local database. Tests empty that one, so load it again after them.
- Browsers never talk to the database; the Next.js server does, and checks roles.
- Secrets live in gitignored `.env*` files and Vercel settings only.
- `/.research/` holds real student data and HSU page captures. It is
  gitignored; never commit it.

## Stack

Node 26 · Next.js 15 (App Router, TypeScript, Tailwind) · Prisma 6 · Supabase
Postgres + Storage · Vercel (`fra1`) · GitHub `matiows/HSU-Management` ·
Vitest + Playwright, run by GitHub Actions.

## How work is done

V1 is built slice by slice (`docs/v1-plan.md`), following `docs/workflow.md`:
grill the owner → spec and tickets the owner approves → one fresh chat per
ticket, tests first → pull request; the owner merges. Keep chats short: one
feature or ticket per chat. Migrations reach production when their ticket
passes; any other production change only with the owner's yes.

Every staff change goes through `auditedChange()` (`src/lib/audit.ts`).
Student-facing text lives in `src/i18n/am.ts` and `src/i18n/en.ts` only. In
Amharic text, keep words normally used in English (e.g. months) in English.

## Domain words

- **Term:** Populi-style label, e.g. `2026-2027: Fall 3 (11-12/2026)`.
- **Course:** catalog subject. `HMA-ETHM-501` መጽሐፍ ቅዱስ ጥናት (Bible Study) →
  `HMA-ETHM-502` ሳይንስ እና ሃይማኖት (Science and Religion) →
  `HMA-ETHM-503` ዕቅበተ እምነት (Apologetics).
- **TermCourse:** a course in a specific term (don't call it an "offering").
- **Registration:** one student, one course, one term.

## Environment gotchas

- Run `nvm use` first; this Mac defaults to Node 18, the project needs 26.
- Never load `.env.prod-admin.local` into a shell. Use
 `npx dotenv -e .env.prod-admin.local -o -- <one command>`.
- Never create `.env.production.local`: Next.js loads it on its own for
 `next build` / `next start`, pointing local builds at production.
- Keep the Supabase CLI unlinked from the cloud project.
- Commits must be authored by `matiows <matiowsgebremeskell@gmail.com>` (set in
  this repo's git config) or Vercel blocks the deploy. Vercel matches the
  author through the GitHub login linked to the Vercel account; GitHub can be
  linked to only one Vercel account at a time.
- Cursor occupies port 3100 locally; browser tests use 3210.
- GitHub: account `matiows`, repo `matiows/HSU-Management` (public since
  26 Dec 2026: never commit real student data or secrets). Vercel:
  account `matiows`, project `matiows-projects/st-philip-college`, live at
  https://st-philip-college.vercel.app.

## Decided product rules (summary)

- We are St. Philip College under Holy Sophia University, not HSU. Navy
 `#0D1D41` and gold `#FFCF01` from the HSU logo; the HSU seal appears only
 beside the "Holy Sophia University" line.
- Student site: Amharic default, English toggle. Staff site: English.
- Two student forms (New, Existing). Existing students find themselves by
  searching name / email / phone and clicking their name; no student login.
- Steps: basic info → course & payment → scholarship questions (only if they
  ticked "consider me", after a confirm popup) → review & submit.
- Fee is set per term by an Admin (pre-filled from the last term; 1600 to
  start). Receipt counts only after staff approve it.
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

The full decision record is `docs/decisions.md`.
