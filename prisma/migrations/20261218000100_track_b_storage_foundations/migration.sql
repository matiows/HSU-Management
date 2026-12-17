-- Track B: scholarship-only payment status + optional bank on receipt submit
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'AWAITING_SCHOLARSHIP';

ALTER TABLE "PaymentSubmission" ALTER COLUMN "bankAccountId" DROP NOT NULL;
