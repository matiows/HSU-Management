-- When an Admin took a scholarship back that was given by mistake (Slice 8): it then reads as never given,
-- not as one that ended. Additive: the column may be empty, and the code that is live doesn't read it.
ALTER TABLE "ScholarshipGrant" ADD COLUMN     "undoneAt" TIMESTAMP(3);
