# Code map (read this instead of exploring the whole repo)

Keep this short and current: update it when a slice adds a new area or pattern.

## Where things are

| Area | Path |
|------|------|
| Database schema / migrations | `prisma/schema.prisma`, `prisma/migrations/` |
| Local sample data | `prisma/seed-data.ts` (`npm run db:seed`) |
| Student pages (Amharic default, English switch) | `src/app/(student)/`: `register/new`, `register/existing`, `scholarship`, `late-submission` (placeholders until Slices 5–9) |
| Student text | `src/i18n/am.ts`, `src/i18n/en.ts` (only place for student-facing words) |
| Staff sign-in, first password, sign-out | `src/app/(staff)/` |
| Staff pages (signed in) | `src/app/(staff)/(signed-in)/`: `home`, `account/password`, `staff-accounts`, `terms-courses` (tabs Terms / Courses / Payment / Contacts), `students` (directory list + student page) |
| Staff layout, sidebar, breadcrumbs | `src/components/staff-shell.tsx` (`TRAILS` for breadcrumbs) |
| Roles and sidebar sections | `src/lib/permissions.ts` (`canAccess(role, section)`; `studentDirectory` for all roles) |
| Student directory rules / list / page | `src/lib/student-directory-rules.ts`, `src/lib/result-conflict-rules.ts`, `src/lib/students.ts` (`listDirectory`, `getStudentPage`, status/result/flags, `updateStudentProfile`, `addPastHistory`, `deleteStaffHistory`), `src/lib/student-profile-rules.ts` (profile parsing, duplicate phone/email matching) |
| Who is signed in | `src/lib/staff-session.ts` (`requireStaff()`) |
| Audit history | `src/lib/audit.ts` (`auditedChange`, `auditedChangeIn` inside a transaction) |
| Results | `src/lib/result.ts` (`ok`, `fail`, `Result<T>`) |
| Shared UI | `src/components/page-header.tsx` (`PageHeader`, `SettingsSection`, `StatusBadge`), `form-parts.tsx` (fields, buttons, messages, warnings, confirm popup, dialog), `styles.ts` (class helpers usable from server components) |
| Receipt file names / paths | `src/lib/file-rules.ts` (term slug, sanitize, Addis timestamp) |
| Private Storage (signed temp upload, promote, HEIC→JPEG, tmp cleanup) | `src/lib/storage.ts`; cron `src/app/api/cron/cleanup-temp-files/route.ts` (`CRON_SECRET`) |
| Default why-we-charge notes | `src/lib/payment-note-defaults.ts` (seeded into Settings) |
| Scholarship answer keys / limits | `src/lib/scholarship-rules.ts` |
| Fee display (Birr/ብር) + receipt validation | `src/lib/payment-display-rules.ts` |

Built so far: Slice 0 (foundation), Slice 1 (staff accounts and roles),
Slice 2 (terms, courses, fee per term, opening window, bank accounts, payment
note, contacts), Slice 4 (student directory), Slice 5 Track A (New form
register → thank-you / edit / cancel). Track B storage foundations add
`AWAITING_SCHOLARSHIP`, nullable payment bank, and private Storage helpers
before payment UI. The schema still has draft tables for later slices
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
- **Pages** check access: `requireStaff()` then `canAccess(...)`, else
  `<NoAccess />`.
- Server components can't call functions exported from a `"use client"`
  file; put shared class helpers in `src/components/styles.ts`.
- Times: Addis Ababa (UTC+3), shown on the 12-hour clock; helpers in
  `catalog-rules.ts` (`formatAddis`, `parseAddisTime`).

## Tests

- `tests/db/helpers.ts`: `resetDatabase` (empties local tables and sign-ins),
  `createStaff`, `registerStudent`. Database tests empty the local database;
  run `npm run db:seed` afterwards for sample data.
- `e2e/helpers.ts`: `createTestStaff`, `signInAndWait`, `testTag` and
  `removeTestData` (unique data per test so tests run in parallel),
  `createTestCourse(s)`, `createTestTerm`, `expectNoSidewaysScroll`.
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
