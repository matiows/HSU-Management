# Dashboard: Home shows what is waiting

## Goal

Staff sign in and see at once what waits for them: how many, and how long the oldest
has waited. A click opens exactly that list. The menu shows the numbers of their own work.
Two things that were never built leave the site until V2.

## Decisions

`docs/decisions.md` → **The end of V1**: what each role sees, and the owner's answers of
2 Jan 2027 (two terms, the menu number, the old Home goes).

## What each role sees

| Line on Home | Opens | Teacher | Assistant | Admin | Super Admin |
|---|---|---|---|---|---|
| Registered, per term (two terms) | Directory, that term | yes | yes | yes | yes |
| "3 receipts to review" | Payment review | | yes | yes | yes |
| "2 scholarships to decide" | Scholarship review | | | yes | yes |
| "1 student not told yet about their scholarship" | Covered automatically | | | yes | yes |
| "4 students still to enroll on HSU in Spring 1" | HSU enrollment, that term | yes | | yes | yes |
| "16 results missing in Fall 3" | Directory, that term, "Not set (took the course)" | yes | | yes | yes |
| "2 warnings about late results" | New list | yes | | yes | yes |
| "5 students haven't paid yet" | Not paid | | yes | yes | yes |
| "1 staff member still has a temporary password" | Staff accounts | | | | yes |

## Set in this spec (approved together with it)

1. **The two terms** are the last one that has started and the one after it. Today (2 Jan
   2027) that is Fall 3, "Ends 3 Jan", and Spring 1, "Starts 4 Jan". From 4 January it is
   Spring 1 and Spring 3. In the days between two terms the one that just ended stays until
   the next one starts. They always show, also with 0.
2. **Registered** counts everyone with a course in that term, paid or not, as the directory
   does, so the number and the list are always the same.
3. **A line shows only while something waits.** When nothing does, Home says "Nothing is
   waiting right now."
4. **Order:** work for staff first, then what waits for somebody else (not paid, temporary
   password).
5. **How long:** "oldest waiting 2 days", counted as in the list that opens. Results say when
   the term ended instead. The temporary password line has no time.
6. **Still to enroll** looks at the same two terms, one line per term. Once a term isn't one of
   the two any more, its students show under "results missing".
7. **Results missing** starts the day after a term's last day, one line per term, the oldest
   term first. It stays until every result is set. It counts only students who took the course:
   paid, covered by a scholarship, ticked as enrolled on HSU, or added to the term by staff (owner,
   2 Jan 2027). Somebody who never paid and was never enrolled has no result on HSU; they stand in
   "haven't paid yet". The Result filter of the directory gets the same rule as one more choice, so
   the click opens exactly these students. "Not set" stays as it is.
   A student who stopped halfway gets the result Failed; their status changes nothing here.
8. **"Temporary password"** instead of "hasn't signed in yet": the site can't tell a new person
   from one whose password was just reset, and both still have to sign in.
9. **Warnings about late results** get a small list: student, course and term, what it
   contradicts, since when, the oldest first. A click opens the student's page, where "Mark as
   checked" works as today. Home is the way in; the menu gets no new entry.
10. **In the menu**, a number means "work for you":
    - Payment review: receipts to review.
    - Scholarship review: scholarships to decide plus students not told yet.
    - HSU enrollment: still to enroll, both terms together. Not for Assistants, who can't tick
      anybody off.
    - Student directory and Staff accounts: no number. The directory opens on all students, so
      "16" next to it would say nothing; missing results and warnings stand on Home.
    - No number when it is 0. On phones the numbers stand in the opened menu; its button gets no dot.
11. **The numbers are fresh** every time staff open a page, and right after they finish
    something. They don't count up by themselves while a page stays open.
12. **If counting fails**, the page still opens, and Home says that the numbers can't be shown
    right now. Never a 0 that isn't true.

## Done when

- Each of the four roles signs in and sees only their own lines, with the same number as the
  list behind it.
- An Assistant approves the last receipt: the line on Home and the number in the menu are gone.
- On the day after a term ends, a Teacher sees how many results are missing and opens exactly
  those students. Somebody who never paid isn't among them.
- `/late-submission` no longer exists and "CSV import" isn't in the menu.

## Out of scope

- Emails and Telegram alerts to staff (V2).
- Receipts and enrollments where the student wasn't told yet: they keep "Not told yet" in their
  own lists.
- Charts and totals over time.

## Tickets

| # | Ticket | Blocked by | Type |
|---|--------|------------|------|
| 01 | [New Home, and the clean-up](01-home-and-clean-up.md) | none | AFK |
| 02 | [Results missing and late results](02-results.md) | 01 | AFK |
| 03 | [Numbers in the menu](03-menu-numbers.md) | 01 | AFK |

One branch `dashboard`, one merge. No database change expected.

## Status

Approved by the owner 2 Jan 2027, with three answers for tickets 02 and 03 the same day. Branch
`dashboard`: all three tickets are done.
