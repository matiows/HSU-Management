/**
 * One-off: create the Populi term list with fee 1600 and all catalog courses.
 *
 * Local:  npx tsx scripts/seed-terms.ts
 * Prod:   npx dotenv -e .env.prod-admin.local -o -- npx tsx scripts/seed-terms.ts --production
 */
import { PrismaClient } from "@prisma/client";
import { parseTermLabel } from "../src/lib/catalog-rules";

const FEE = 1600;

const LABELS = [
  "2024-2025: Spring 1 (1-2/2025)",
  "2024-2025: Spring 3 (3-4/2025)",
  "2024-2025: Summer 1 (5-6/2025)",
  "2024-2025: Summer 3 (7-8/2025)",
  "2025-2026: Fall 1 (9-10/2025)",
  "2025-2026: Fall 3 (11-12/2025)",
  "2025-2026: Spring 1 (1-2/2026)",
  "2025-2026: Spring 3 (3-4/2026)",
  "2025-2026: Summer 1 (5-6/2026)",
  "2025-2026: Summer 3 (7-8/2026)",
  "2026-2027: Fall 1 (9-10/2026)",
  "2026-2027: Fall 3 (11-12/2026)",
  "2026-2027: Spring 1 (1-2/2027)",
  "2026-2027: Spring 3 (3-4/2027)",
  "2026-2027: Summer 1 (5-6/2027)",
  "2026-2027: Summer 3 (7-8/2027)",
  "2027-2028: Fall 1 (9-10/2027)",
  "2027-2028: Fall 3 (11-12/2027)",
] as const;

function isLocalUrl(url: string | undefined): boolean {
  if (!url) return false;
  return url.includes("127.0.0.1") || url.includes("localhost");
}

/** From "(1-2/2025)" → first day of month 1 and last day of month 2 in that year. */
function datesFromLabel(label: string): { startsOn: Date; endsOn: Date } {
  const match = /\((\d{1,2})-(\d{1,2})\/(\d{4})\)$/.exec(label);
  if (!match) throw new Error(`No month range in label: ${label}`);
  const startMonth = Number(match[1]);
  const endMonth = Number(match[2]);
  const year = Number(match[3]);
  const startsOn = new Date(Date.UTC(year, startMonth - 1, 1));
  const endsOn = new Date(Date.UTC(year, endMonth, 0)); // last day of endMonth
  return { startsOn, endsOn };
}

async function main() {
  const allowProd = process.argv.includes("--production");
  if (!allowProd && !isLocalUrl(process.env.DATABASE_URL)) {
    console.error("Refusing to write to a non-local database without --production.");
    process.exit(1);
  }
  if (allowProd && isLocalUrl(process.env.DATABASE_URL)) {
    console.error("--production was set but DATABASE_URL looks local.");
    process.exit(1);
  }

  const db = new PrismaClient();
  try {
    let actor = await db.staffUser.findFirst({
      where: { role: "SUPER_ADMIN", active: true },
      orderBy: { createdAt: "asc" },
    });
    if (!actor && !allowProd) {
      actor = await db.staffUser.create({
        data: {
          email: "term-seed@local.test",
          name: "Term seed script",
          role: "SUPER_ADMIN",
          active: true,
        },
      });
      console.log("Created local Super Admin placeholder for audit.");
    }
    if (!actor) {
      console.error("No active Super Admin to record the audit.");
      process.exit(1);
    }

    const courses = await db.course.findMany({
      where: { active: true },
      orderBy: { sequence: "asc" },
      select: { id: true, code: true },
    });
    if (courses.length === 0) {
      console.error("No active courses in the catalog.");
      process.exit(1);
    }

    let created = 0;
    let skipped = 0;

    for (const label of LABELS) {
      const parsed = parseTermLabel(label);
      if (!parsed.ok) {
        console.error(label, parsed.error);
        process.exit(1);
      }
      const existing = await db.term.findUnique({ where: { label } });
      if (existing) {
        console.log(`skip  ${label}`);
        skipped += 1;
        continue;
      }

      const { startsOn, endsOn } = datesFromLabel(label);
      const term = await db.$transaction(async (tx) => {
        const createdTerm = await tx.term.create({
          data: {
            label: parsed.value.label,
            academicYear: parsed.value.academicYear,
            season: parsed.value.season,
            seasonNumber: parsed.value.seasonNumber,
            startsOn,
            endsOn,
            fee: FEE,
            termCourses: { create: courses.map((course) => ({ courseId: course.id })) },
          },
        });
        await tx.auditEntry.create({
          data: {
            staffUserId: actor.id,
            action: "term.create",
            entityType: "Term",
            entityId: createdTerm.id,
            before: undefined,
            after: {
              label,
              fee: FEE,
              courseCodes: courses.map((c) => c.code),
              source: "scripts/seed-terms.ts",
            },
          },
        });
        return createdTerm;
      });

      console.log(`add   ${term.label} · ${FEE} · ${courses.length} courses`);
      created += 1;
    }

    console.log(
      `\nDone (${allowProd ? "production" : "local"}): created ${created}, skipped ${skipped}, fee ${FEE}, courses ${courses.map((c) => c.code).join(", ")}.`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
