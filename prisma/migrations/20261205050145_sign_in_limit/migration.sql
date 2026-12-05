-- CreateTable
CREATE TABLE "SignInLimit" (
    "email" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "lockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SignInLimit_pkey" PRIMARY KEY ("email")
);


-- Server-only table, like every other (see lock_down_public_access).
ALTER TABLE "SignInLimit" ENABLE ROW LEVEL SECURITY;
