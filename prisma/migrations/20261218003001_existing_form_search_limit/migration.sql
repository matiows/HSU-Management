-- CreateTable
CREATE TABLE "SearchLimit" (
    "keyHash" TEXT NOT NULL,
    "searches" INTEGER NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SearchLimit_pkey" PRIMARY KEY ("keyHash")
);

-- CreateIndex
CREATE INDEX "SearchLimit_windowStart_idx" ON "SearchLimit"("windowStart");


-- Server-only table, like every other (see lock_down_public_access).
ALTER TABLE "SearchLimit" ENABLE ROW LEVEL SECURITY;
