-- Each student form has its own opening time, and terms open by themselves (owner, 26 Dec 2026).
-- Additive: the code that is live reads and writes only "opensAt" and "closesAt", which stay as
-- they are and still mean one opening time for both forms.
ALTER TABLE "Term"
    ADD COLUMN "newOpensAt" TIMESTAMP(3),
    ADD COLUMN "existingOpensAt" TIMESTAMP(3),
    ADD COLUMN "opensAutomatically" BOOLEAN NOT NULL DEFAULT true;

-- Automatic opening starts with Spring 3 2027. Spring 1 2027 (from 4 Jan) and every earlier term
-- open only when an Admin opens them, so nothing opens by itself when this is deployed.
UPDATE "Term" SET "opensAutomatically" = false WHERE "startsOn" <= DATE '2027-01-04';
