# Term dates and order

## Goal

Every term has real start and end dates, and the whole site uses them to know
which term is current, which is next and in what order a student took their
courses. Admins can't create a mistyped label or a term without dates, and
students can't register for a term that is already half over.

## Decisions

All in `docs/decisions.md` → **Term dates and order (owner, 19 Dec 2026)**,
with five details added on 26 Dec 2026 (marked there with that date).
They replace, as each ticket is built: pasting labels and optional dates
(Terms), "open until closed" (Opening registration), the list order from D14,
and "latest course by last edit" (student directory).

## Done when

- An Admin adds one or several terms on one page by picking the year and term
  and entering dates; the label is written for them.
- Missing, overlapping or clearly wrong dates are refused with a clear message.
- Each list of terms has the order that suits its job; a student's history
  shows the real order of their courses, whatever was edited last.
- Registration for a term closes by its halfway day, and staff see that date.
- With two terms open, students see which is current and which is upcoming.
- The database refuses a term without dates (from ticket 01 on).

## Out of scope

- Storing months, pre-filled dates, terms outside the six.
- Loading the 117 students' past courses (the owner handles that).
- The next-course rule (done in UI pass ticket 13).

## Tickets

| # | Ticket | Blocked by | Type |
|---|--------|------------|------|
| 01 | [Create terms by picking](01-create-terms-by-picking.md) | UI pass 12 | AFK |
| 02 | [One source of term order](02-term-order.md) | 01 | AFK |
| 03 | [Registration closes by halfway](03-registration-closes-halfway.md) | 01 | AFK |

## Order and release

After the UI pass is merged, before Slice 7. Branch `term-dates`, one fresh
chat per ticket, one merge.

**The live site has no terms** since 19 Dec 2026 (deleted at the owner's
request; backup on the owner's Mac in `.research/backups/`). Until an Admin
adds and opens a term, students see "registration is closed".

**If terms are added on the live site before this slice is merged,** check
them with the owner first: a term past its halfway day closes to students the
moment ticket 03 is deployed.

## Status

Planned 19 Dec 2026. All three tickets done and merged in
[PR #17](https://github.com/matiows/HSU-Management/pull/17) (26 Dec 2026). The
database rule was first a fourth ticket; it moved into 01 once the live terms
were deleted.
