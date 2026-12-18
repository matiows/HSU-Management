# How each feature gets built (one fresh chat per step)

Adapted from Matt Pocock's AI coding workflow (aihero.dev, `mattpocock/skills`).
The idea: models do their best work in a fresh, short chat. Long chats get
slower, dumber and much more expensive, so **never carry one chat across
features or tickets**. Everything a new chat needs lives in the repo.

## The flow for a slice

1. **Grill (owner + agent, one chat).** The agent reads the docs, then
   interviews the owner about every undecided part of the slice until nothing
   is left to guess. Planning always needs the owner; building doesn't.
2. **Spec + tickets (same chat).** The agent writes the answers into
   `docs/decisions.md`, writes the slice spec to
   `docs/slices/slice-N/spec.md`, and splits it into tickets
   `docs/slices/slice-N/NN-short-name.md`. The owner approves the spec and the
   ticket list once (this replaces the old separate "acceptance checklist").
   Commit them on a branch `slice-N-plan` and open a PR, or commit them on the
   slice branch.
3. **Build (one fresh chat per ticket).** The agent reads the ticket, writes the
   failing tests first, makes them pass, runs only the related tests, and opens
   a PR (or pushes to the slice branch). GitHub runs the full suite. Tickets
   with no blockers can be built in parallel by different models.
4. **Close the slice (one short chat).** Full local check if needed, a few
   screenshots for the owner, update the Status in `docs/v1-plan.md`, check
   production has every migration of the slice (they go there as each ticket
   passes), owner merges.

If a chat gets long (roughly 100K tokens, or it starts making odd mistakes),
stop, write what's left into the ticket file, and start a new chat.

## Prompts to paste into a new chat

**Start of any chat**

> Read `AGENTS.md`, then `docs/v1-plan.md` (Status section), `docs/workflow.md`
> and `docs/codebase.md`. Tell me in a few lines what's built and what's next.
> Don't change anything yet.

**Grill for a slice**

> Grill me on Slice N from `docs/v1-plan.md`. Read `docs/decisions.md` first and
> don't ask what's already decided. Interview me relentlessly about every
> aspect of this slice until we reach a shared understanding. Walk down each
> branch of the design tree, resolving dependencies between decisions one by
> one. Give a recommendation for each question. When we're done, write the
> decisions, the spec and the tickets as described in `docs/workflow.md`.

**Build a ticket**

> Build ticket `docs/slices/slice-N/NN-name.md` and nothing else. Follow
> `docs/workflow.md` (Build rules). If anything isn't decided, stop and ask me.

**Close a slice**

> Close Slice N per `docs/workflow.md`: check all its tickets are done, run the
> checks, take at most 3 screenshots, update the Status in `docs/v1-plan.md`,
> and confirm production has all of the slice's migrations.

## Build rules (for ticket chats)

- Work on the slice branch (`slice-N-short-name`); commits authored by
  `matiows <matiowsgebremeskell@gmail.com>`.
- Tests first: write the failing test from the ticket's acceptance list, then
  the code. Rule tests in `tests/rules/`, database tests in `tests/db/`,
  browser tests in `e2e/` (desktop and 360px phone).
- Run only what the ticket touches while working, e.g.
  `npx vitest run tests/db/terms.test.ts` or
  `npx playwright test e2e/terms-courses.spec.ts`. Before pushing:
  `npm run typecheck`, `npm run lint`, and the ticket's tests. Let GitHub run
  the full suite.
- Develop and test on the local database. New database changes are a new
  Prisma migration (see `docs/setup.md`); once the ticket's gate passes and
  the migration is committed, apply it to production as well (no need to
  ask; additive only). Nothing else touches production without the owner's
  yes.
- Don't decide product behaviour. If the ticket or `docs/decisions.md` doesn't
  answer it, ask the owner (multiple-choice tool, recommendation first).
- Screenshots only when the ticket says so, at most 2–3.
- Mark the ticket `Status: done` with the PR link when finished.

## Spec template (`docs/slices/slice-N/spec.md`)

```markdown
# Slice N: name

## Goal
One paragraph: who uses it and what they can do afterwards.

## Decisions
Bullets, each pointing to `docs/decisions.md` where it's recorded.

## Done when
Plain-language acceptance list (what the owner can try).

## Out of scope
What this slice deliberately doesn't do.

## Tickets
| # | Ticket | Blocked by | Type |
|---|--------|------------|------|
| 01 | ... | none | AFK |
```

## Ticket template (`docs/slices/slice-N/NN-short-name.md`)

```markdown
# NN: short name
Status: todo | in progress | done (PR link)
Blocked by: none | NN, NN
Type: AFK (can be built without the owner) | HITL (needs the owner)

## What it delivers
A thin end-to-end piece: database → server → page → tests. Demoable alone.

## Acceptance
- [ ] Testable statements, each becoming a test.

## Notes
Files likely touched, existing helpers to reuse, decisions that apply.
```

Ticket rules: each one fits a single fresh chat (if it feels big, split it);
cuts through every layer rather than doing "all the database first"; does the
riskiest or least-known part first; lists real blockers only.
