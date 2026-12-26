# 03: No surprises
Status: done (Terms tab f8e4e10, Existing form 8f8b591, the question's rules
bfac275, asked on every form 59de5db, closing by the
schedule form 5809a1e, column width ba92091)
Blocked by: 01, 02
Type: AFK

## What it delivers
Registration never opens, and another term's opening never moves, without the
Admin being told first. The Terms tab is easy to scan. A student who is already
registered for the next term reads that, not another term's date.

## Acceptance
**Staff: asked before saving**
- [x] Changing, adding or deleting a term that moves another term's automatic
      opening asks first and names that term with its old and new date.
      Example: Spring 3 2027 ending 11 Apr instead of 25 Apr moves Summer 1's
      opening for new students from 30 Mar to 23 Mar.
- [x] The question also says when the other term would open as soon as it is
      saved, would no longer be open, or would no longer open by itself.
- [x] Creating a term whose automatic opening time has already passed asks
      first, and says for which students it opens right away.
- [x] The same question when a save on the term's page opens the term by its
      automatic time: new dates, a first course, or automatic opening turned
      back on.
- [x] The schedule form also asks before a save closes a term that is open by
      its automatic time, e.g. "Open automatically" unticked (owner, 26 Dec
      2026, after the first build). "Close now" stays one click.
- [x] Cancel saves nothing and keeps what the Admin entered. One save asks at
      most one question: what is asked today about the closing date and about
      two terms open at once is part of the same one.
- [x] No question when no opening changes: times set by an Admin, automatic
      opening off, terms past their halfway day. "Open now" asks nothing new.

**Staff: Terms tab**
- [x] A term that opens later shows only the dates, with the year, e.g.
      "New 2 Feb 2027 · Existing 22 Feb 2027"; one line on desktop, at most two
      at 360px. Open, open for one form only, and closed are just as short.
      Times and the closing date stay on the term's own page.

**Students: Existing form**
- [x] When no term is open for existing students and they are already
      registered in one that is going to open for them, they read "You're
      already registered for {term} ({course})." ·
      "ለ{term} አስቀድመው ተመዝግበዋል ({course})።" with the support contacts,
      instead of a later term's opening date.
- [x] A student registered only in a term that is running or over still reads
      when the next one opens.
- [x] Rule, database and browser tests (desktop and 360px; student text in
      Amharic and English).

## Notes
- Work out the effect by comparing every term's openings before and after the
  change, with the same rules as `withWindows` / `windowState`; don't write a
  second version of the rule. Check it on the server inside `lockTerms`, like
  `updateTerm` does with `confirmed`.
- The usual "already registered" message, while a term is open, stays as it is.
- The owner confirmed the student sentence (26 Dec 2026).
- No database change.
