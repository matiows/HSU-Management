-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Settings" DROP COLUMN "registrationFee";

-- AlterTable: existing terms (local test data only) get the old fixed fee
ALTER TABLE "Term" DROP COLUMN "acceptingRegistrations",
ADD COLUMN     "closesAt" TIMESTAMP(3),
ADD COLUMN     "fee" INTEGER NOT NULL DEFAULT 1600,
ADD COLUMN     "opensAt" TIMESTAMP(3),
ALTER COLUMN "startsOn" SET DATA TYPE DATE,
ALTER COLUMN "endsOn" SET DATA TYPE DATE;

ALTER TABLE "Term" ALTER COLUMN "fee" DROP DEFAULT;

-- The confirmed course catalog
INSERT INTO "Course" ("id", "code", "nameAm", "nameEn", "sequence") VALUES
  ('course_hma_ethm_501', 'HMA-ETHM-501', 'መጽሐፍ ቅዱስ ጥናት', 'Bible Study', 1),
  ('course_hma_ethm_502', 'HMA-ETHM-502', 'ሳይንስ እና ሃይማኖት', 'Science and Religion', 2),
  ('course_hma_ethm_503', 'HMA-ETHM-503', 'ዕቅበተ እምነት', 'Apologetics', 3)
ON CONFLICT DO NOTHING;
