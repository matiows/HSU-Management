# Next term opens automatically

## Goal

The registration link can be shared at any time. When one term stops taking
registrations, the next one opens without an Admin having to remember it:
first for new students, then for existing students a week before the term
starts.

## Decisions

All in `docs/decisions.md` → **Next term opens automatically (owner,
26 Dec 2026)**. They change "one opening time per term" (Opening
registration) and "with one term nothing extra shows" (Term dates 03).

## Done when

- With nobody touching the site, a new student can register for Spring 3 2027
  from 2 Feb 2027 and an existing student from 22 Feb 2027; both close at the
  end of 29 Mar 2027.
- From 2 to 21 Feb 2027 an existing student is told when registration opens.
- Both forms always show when the term starts.
- Staff see both opening dates of a term and can change either one.
- Spring 1 2027 stays closed until an Admin opens it.

## Out of scope

- Reminders to students that registration has opened (Telegram, later slice).
- Changing the halfway closing or the result-conflict warnings.

## Tickets

| # | Ticket | Blocked by | Type |
|---|--------|------------|------|
| 01 | [Opening times per form](01-opening-times-per-form.md) | none | AFK |
| 02 | [What students see](02-what-students-see.md) | 01 | AFK |
| 03 | [No surprises](03-no-surprises.md) | 01, 02 | AFK |

## Order and release

Before Slice 7 (owner, 26 Dec 2026). Branch `auto-opening`, one merge.
Needed live by 2 Feb 2027. If it isn't, an Admin schedules Spring 3 by hand.

**Before the merge:** Spring 1 2027 opens by hand, so without a planned opening
the closed forms name Spring 3 ("opens on 2 Feb 2027") and students may think
Spring 1 isn't offered. Agree with the owner on a planned opening date for
Spring 1, or merge when it opens.

## Status

Approved by the owner 26 Dec 2026. Ticket 03 was added by the owner the same
day. All three tickets are done and merged
([PR #18](https://github.com/matiows/HSU-Management/pull/18), 26 Dec 2026).
Spring 1 2027 was opened right after the merge, at the owner's request.
