# Setup: environments, database, deploys

How HSU Management runs on your computer and in production, and the rules for
changing the database. Read this before touching anything that writes data.

## The shape

```
your laptop                                   cloud
───────────                                   ─────
Next.js dev server (npm run dev)              Vercel (region fra1)
        │                                            │
        ▼                                            ▼
local Supabase in Docker  ◄─ all dev & tests   Supabase "HSU's Project" (eu-central-1)
(test data, wiped freely)                      = PRODUCTION, real students
        ▲                                            ▲
        └── prisma/migrations/*.sql ── applied here first, then to production when the ticket passes
```

- There is **one** cloud Supabase project and it is production.
- Everything you build or test on the laptop uses the **local copy**, never production.
- Browsers never talk to the database. Every read and write goes through the
  Next.js server, which connects as the table owner and checks staff roles.
  The public Supabase roles have no access to any table (see the
  `lock_down_public_access` migration).

## Environments and where their settings live

| Where | Database | Settings file |
|---|---|---|
| `npm run dev` on your laptop | local Docker copy | `.env` (local demo keys; gitignored) |
| Vercel preview deploys (branches) | none (pages only, nothing saves) | none set |
| Vercel production (`main`) | HSU's Project | Vercel env vars (Production) |
| Migration dry runs / pushes | HSU's Project | `.env.prod-admin.local` (gitignored) |

Production facts: project ref `dkrxkmfbzuynofcsbpre`, region `eu-central-1`,
pooler host `aws-1-eu-central-1.pooler.supabase.com` (port 6543 pooled for the
app, 5432 direct for migrations).

The Supabase **secret key** is server-only. It goes in Vercel's server env
vars and `.env*` files, never in browser code and never in `NEXT_PUBLIC_*`.

## Daily development

Requirements: Docker Desktop running, Supabase CLI, Node 26 (`nvm use` reads
`.nvmrc`; Vercel builds with 26.x too), `psql` (`brew install libpq`, binary at
`/opt/homebrew/opt/libpq/bin/psql`).

```bash
nvm use
supabase start -x realtime,imgproxy,mailpit,postgres-meta,edge-runtime,logflare,vector,supavisor
npm run db:seed             # local test data: 3 courses, a sample term, settings
npm run dev                 # http://localhost:3000, uses the local copy via .env
supabase stop               # when done (add --no-backup to throw local data away)
```

Never load `.env.prod-admin.local` into your shell (`source`, `set -a`, etc.).
Prisma prefers shell values over `.env`, so a leftover production URL would
silently redirect local commands to production. Use `npx dotenv -e
.env.prod-admin.local -o -- …` for the single command that needs it.

The production file is deliberately **not** called `.env.production.local`:
Next.js loads that name by itself for `next build` / `next start`, so a local
production build would talk to production. Never create a file with that
name. To run the browser tests the way GitHub does (production build):
`npx dotenv -e .env -o -- env CI=1 npx playwright test`.

### Staff sign-in locally

Staff sign in through the local Supabase Auth. The Next.js server makes every
sign-in call (with `SUPABASE_PUBLISHABLE_KEY`, not exposed to browsers) and
keeps the session in an http-only cookie that lasts 7 days from last use.
To get a first account on a fresh local copy:

```bash
npm run staff:first-super-admin -- --name "Your Name" --email you@example.com
```

It prints a temporary password; sign in at http://localhost:3000 and choose
your own. Create everyone else on the Staff accounts page. `npm test` wipes
local staff and sign-in accounts, so run the command again afterwards.

Keep the CLI unlinked from the cloud project (`supabase/.temp` must not hold a
project link); a linked CLI renames the local containers and can target
production. Commands given `--project-ref` (e.g. `supabase projects api-keys`)
quietly write `supabase/.temp/linked-project.json`; delete it straight after.

## Tests

```bash
npm test                    # rule + database tests (Vitest), local database only
npm run test:e2e            # browser tests (Playwright), desktop and 360px phone
npm run typecheck
```

- Rule tests: `tests/rules/`. Database tests: `tests/db/` (they empty the
  local tables; run `npm run db:seed` afterwards if you want sample data back).
  Browser tests: `e2e/`.
- A full browser run against `next dev` can time out on slow pages, and each
  run leaves test staff accounts behind (`npm test` clears them). For a full
  run, use `npm test` first, then `npm run db:seed` (the browser tests need the
  three courses), then the production-build command above.
- First run of browser tests: `npx playwright install chromium`.
- GitHub Actions (`.github/workflows/tests.yml`) runs everything on every pull
  request and on `main`, against a fresh local Supabase inside the runner: three
  jobs side by side (rules and database; browser on desktop; browser on phone, then
  the tests that change shared data), 20 minutes at most each.
- npm on Node 26 only runs install scripts listed under `allowScripts` in
  `package.json`. When a package that needs one is added or upgraded, run
  `npm install-scripts ls` and approve it.

Local Supabase: API `http://127.0.0.1:54321`, database port `54322`,
dashboard (Studio) `http://127.0.0.1:54323`. `supabase status -o env` prints
the local keys.

### A second local database

To test something while another chat or agent uses the main local database, make a
second git worktree with its own copy of `node_modules` and its own `.env`, in which
`DATABASE_URL` and `DIRECT_URL` end in another database name. `npx prisma migrate
deploy` creates it. Run the site on another port than 3210. Two things then fail and
aren't real: `tests/db/staff-accounts.test.ts` (no sign-in tables there), and the payment
link tests that expect port 3210. Drop the database and the worktree afterwards.

### Sample students (optional)

`npx tsx scripts/seed-local-half-students.ts` **replaces all local students**
with half of `.research/students_confirmed.json` and gives them made-up course
history. It refuses non-local database and Storage URLs. Staff logins, audit
history and existing contacts stay; student receipts, grants and other linked
records are replaced. Database replacement is transactional. Old local receipt
objects are removed after commit; new fixture objects are removed on rollback.
The source holds real student data and is not in git, so the script only works
on a Mac that has it. Run this after tests to restore sample students.

There are 22 repeating scenarios: all six statuses; no history; passed, failed
and unset results; passed two courses; already registered; completed program;
retake after fail; continue after fail; an earlier retake after a later course;
feedback; a result-conflict flag; scholarship claim flags; New and Existing
scholarship applications; a pending receipt; receipt plus application; and
receipt plus scholarship claim. The receipts are marked **LOCAL SAMPLE** and
each registration owns a separate object in private local Storage. The unpaid
open-term and feedback examples use `NOT_SUBMITTED` for testing legacy unpaid
rows. Review queues, grants and late submissions wait for their feature slices.

The open term is the first one whose halfway day is still ahead on the day you
run it (registration ends on that day), with all three courses, fee 1600; the
three earlier sample terms are closed (`sampleTerms` in `prisma/seed-data.ts`).
Run it again when the open term has closed. If other local terms already
exist, they are kept. `npm run db:seed` stays the small courses/term/settings
seed used by tests; this optional script adds the student scenarios.

After seeding, `.research/local-seed-scenarios.json` lists each scenario with
the student's name and staff page path, making examples easy to find. It is
gitignored because it contains real names. Implementation:
`scripts/local-student-seed.ts`; coverage: `tests/db/local-student-seed.test.ts`.

Sample terms run from the first Wednesday of their first month to the last
Wednesday of their last month (`sampleTermDates` in `prisma/seed-data.ts`).

## Changing the database

1. Edit `prisma/schema.prisma`.
2. `npm run db:migrate -- --name what_it_does` creates a timestamped SQL file in
   `prisma/migrations/` and applies it to the **local** copy. It refuses to run
   if the database settings point anywhere but `127.0.0.1` / `localhost`.
   - Make changes additive (new column with a default, then backfill). Don't
     rename or drop in the same step, so the code already live keeps working.
   - Security rules (RLS, grants) are written as SQL inside migration files.
     Use `--create-only`, edit the SQL, then run `npm run db:migrate` again.
3. Update the code, typecheck (`npx tsc --noEmit`), build, test locally.
4. **Every migration goes to production too** (owner, 18 Dec 2026): as soon
   as its ticket passes its gate and the migration is committed, without
   asking each time. Additive migrations only; one that drops or renames
   anything needs the owner's yes first (and a backup). Check, apply, check:
   ```bash
   # list what would be applied (should be only this ticket's migration)
   npx dotenv -e .env.prod-admin.local -o -- npx prisma migrate status
   # apply
   npx dotenv -e .env.prod-admin.local -o -- npx prisma migrate deploy
   ```
   Tell the owner what was applied and note it in the ticket and the Status
   in `docs/v1-plan.md`.
5. So the migration is always live **before** the code that needs it is
   merged. New Vercel environment variables likewise go in before the merge.
6. Never edit a migration that has reached production. Fix forward with a new one.

Never change tables, policies or grants by hand in the Supabase dashboard.
If it isn't in `prisma/migrations/`, it doesn't exist.

## Deploying

Push to `main` on GitHub (`matiows/HSU-Management`); Vercel builds and deploys
automatically to https://st-philip-college.vercel.app (Vercel account
`matiows`, project `matiows-projects/st-philip-college`, region `fra1`).
Commits must be authored by `matiows <matiowsgebremeskell@gmail.com>` (set in
this repo's git config); Vercel's free plan blocks deploys from any other
author. Vercel matches the author through the GitHub login linked to the
Vercel account, and GitHub can be linked to only one Vercel account at a time:
linking it elsewhere blocks every deploy here. Other branches get preview
URLs; previews have no database settings on purpose, so test clicks can never
reach real student data.

Production env vars on Vercel: `DATABASE_URL`, `DIRECT_URL`,
`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_PUBLISHABLE_KEY`,
`SUPABASE_STORAGE_BUCKET` (usually `hsu-files`), `CRON_SECRET` (protects
`/api/cron/*`; Vercel Cron sends `Authorization: Bearer $CRON_SECRET`),
`SEARCH_LIMIT_SECRET` (long random string; hashes network addresses for the
Existing-form search limit; search fails without it).

### Private file storage (receipts)

- One private Supabase Storage bucket: `hsu-files` (override with
  `SUPABASE_STORAGE_BUCKET`). No public policies; the browser never uses the
  secret key.
- **Local:** listed in `supabase/config.jsonc` under `storage.buckets`. After
  `supabase start`, `ensurePrivateBucket()` in `src/lib/storage.ts` also
  creates it if missing. Temp uploads go under `tmp/…`; finals under
  `HSU/{term}/{course}/receipt/…`.
- **Production:** create the same private bucket in HSU's Supabase project
  (Storage → New bucket → private, 10 MB limit, mime types JPEG/PNG/WebP/PDF/
  HEIC) **only with the owner's yes**, before shipping Track B receipt
  upload. Or let the first server call to `ensurePrivateBucket()` create it
  using the secret key after that yes.
- Daily Vercel cron (`vercel.json`) hits `/api/cron/cleanup-temp-files` and
  deletes `tmp/` objects older than 24 hours.

## Safety rules for anyone (or any agent) working here

- Nothing that writes runs against production unless the owner asked for that
  exact change.
- Tests, the seed script and `npm run db:migrate` refuse to run unless the
  database host is `127.0.0.1` / `localhost`.
- Secrets never go into git, logs, or command output.
- Every staff change is recorded in `AuditEntry` (who, when, what, which
  record, before and after) through `auditedChange()` in `src/lib/audit.ts`,
  in the same transaction as the change. A database trigger makes the table
  add-only.
- Report real results: if a step failed or was skipped, say so.

## First Super Admin on production

Done once, with the owner's yes, after the `staff_sign_in` migration is live:

```bash
npx dotenv -e .env.prod-admin.local -o -- npm run staff:first-super-admin -- \
  --name "Owner Name" --email owner@example.com --production
```

The command refuses to touch a non-local database without `--production`,
and refuses to run at all once a Super Admin exists.

## Fingerprints of receipts from before

The site stores a fingerprint (`StoredFile.sha256`) with every receipt, to recognise the
same file when it is used again (Slice 7 ticket 07). Receipts that came in before that
get theirs from a script. It reads their files and fills in that one column; it never
changes or deletes a file. On production once the `stored_file_fingerprint` migration is
live, with the owner's yes:

```bash
# shows what it would do, writes nothing
npx dotenv -e .env.prod-admin.local -o -- npx tsx scripts/fill-receipt-fingerprints.ts --production
# fills them in
npx dotenv -e .env.prod-admin.local -o -- npx tsx scripts/fill-receipt-fingerprints.ts --production --write
```

**Run it again after the release:** until then the live code keeps storing receipts without
a fingerprint. Running it twice changes nothing.

The first line says which database and which files it uses. It refuses a database that isn't
local without `--production`, and a database and files that don't belong together. A receipt
is named by its page (`/payments/receipts/…`), never by the student. A file that can't be
read is skipped and named, and the command then ends with an error code. Locally: the same
command without `npx dotenv …` and `--production`.

## Backup

Every night (02:17 Addis Ababa time) GitHub Actions copies all tables of the live database, puts the
copy into an empty database and compares the counts, and keeps 30 daily and 12 monthly copies. **Tables
only, no receipt files.** It also opens the live site, so the free database never pauses.

It runs from a separate private repository in the owner's GitHub account, never from this one: this one
is public, and the copies hold student data. How to restore is in that repository's README. It signs in
as `hsu_backup`, a database login that can only read; its password is only in that repository's secrets.

## Planned, not built yet

- Google Drive sync for files (server storage first).
