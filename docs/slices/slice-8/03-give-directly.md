# 03: Give a scholarship directly
Status: todo
Blocked by: 01
Type: AFK

## What it delivers
An Admin gives a scholarship without an application: from a claim, or on any
student's page. For example to students who had one before this site existed.

## Acceptance
**Student page, section "Scholarship"** (everyone who can open the student sees it)
- [ ] Says whether the student has a scholarship, which courses it covered, since
      when and who gave it. The note is only for Admin and Super Admin.
- [ ] "Give scholarship" (Admin, Super Admin): pick the course, add a short note
      (required). Offered courses: registered and not paid, or the one they would
      take next. The server checks the same.
- [ ] A course they are registered for is covered at once, as in ticket 01.
- [ ] A course they haven't registered for yet waits: "Will cover {course} when they
      register."
- [ ] A student who has a scholarship already: no second one. The section says so.
- [ ] An application for that course waits: no scholarship is given here. The Admin is sent to the
      application and decides there (owner, 29 Dec 2026).
- [ ] A receipt is waiting for that course: the popup says so first, and that the
      money must be given back outside the site.

**Claims box**
- [ ] "Give scholarship" beside "Send payment link" (or beside "Mark as checked" when
      a receipt came with the claim), with the claimed course filled in. The claim is
      closed with it.
- [ ] Shows what the site knows: no scholarship on file; has one, but this is a
      repeated course; or had one that ended, with date and who.

- [ ] Message 4 is ready for a course they are registered for, and "Not told yet" shows in the section
      until it was used. For a course they haven't registered for yet there is no message (owner,
      29 Dec 2026).
- [ ] Two Admins at the same moment give only one scholarship.
- [ ] History says who gave it and for which course.
- [ ] Rule, database and browser tests (desktop and 360px).

## Notes
- Calls `coverRegistration` from ticket 01. Lock the student row before looking for a
  running scholarship.
- "The one they would take next" = after the furthest course taken, as the Existing
  form does (`courseCardsForTerm`); a student without courses: the first one.
- `coverRegistration` closes the open claim of the registration it covers, whoever calls it, so
  nobody finds a claim in "To review" that is settled.
- "Course history" on the student page says "Scholarship details come later.": remove
  that sentence.
