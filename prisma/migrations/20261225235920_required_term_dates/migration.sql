-- Every term has a start and an end date (owner, 19 Dec 2026).
-- One statement on purpose: if any term lacks a date, or ends before it starts,
-- the whole change fails and nothing is altered. It never fills in a date.
ALTER TABLE "Term"
    ALTER COLUMN "startsOn" SET NOT NULL,
    ALTER COLUMN "endsOn" SET NOT NULL,
    ADD CONSTRAINT "Term_endsOn_not_before_startsOn" CHECK ("endsOn" >= "startsOn");
