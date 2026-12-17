import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient, StudentStatus } from "@prisma/client";

type StudentRecord = {
  title?: string | null;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  email?: string | null;
  secondaryEmail?: string | null;
  phone?: string | null;
  secondaryPhone?: string | null;
  gender?: string | null;
  dateOfBirth?: string | null;
  address?: string | null;
  education?: string | null;
  churchServiceRole?: string | null;
  churchParish?: string | null;
  program?: string | null;
  applicationTerm?: string | null;
  applicationStatus?: string | null;
  applicationId?: string | null;
};

function isLocalUrl(url: string | undefined): boolean {
  if (!url) return false;
  return url.includes("127.0.0.1") || url.includes("localhost");
}

function toStatus(applicationStatus?: string | null): StudentStatus {
  const normalized = (applicationStatus ?? "").trim().toLowerCase();
  if (normalized === "accepted") return StudentStatus.ACTIVE;
  return StudentStatus.PROSPECTIVE;
}

function toDate(dob?: string | null): Date | null {
  if (!dob || !dob.trim()) return null;
  const d = new Date(`${dob.trim()}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function main() {
  const args = process.argv.slice(2);
  const allowProd = args.includes("--production");
  const fileArg = args.find((a) => !a.startsWith("--"));

  if (!fileArg) {
    console.error("Usage: npx tsx scripts/import-students.ts <path-to-json> [--production]");
    process.exit(1);
  }

  if (!allowProd && !isLocalUrl(process.env.DATABASE_URL)) {
    console.error(
      "Refusing to write to a non-local database without --production flag."
    );
    process.exit(1);
  }

  const resolved = path.resolve(fileArg);
  const raw = fs.readFileSync(resolved, "utf8");
  const records: StudentRecord[] = JSON.parse(raw);

  const prisma = new PrismaClient();
  let created = 0;
  let updated = 0;

  try {
    for (const r of records) {
      const data = {
        title: r.title || null,
        firstName: r.firstName.trim(),
        middleName: r.middleName || null,
        lastName: r.lastName.trim(),
        email: r.email ? r.email.trim().toLowerCase() : null,
        secondaryEmail: r.secondaryEmail
          ? r.secondaryEmail.trim().toLowerCase()
          : null,
        phone: r.phone ? r.phone.trim() : null,
        secondaryPhone: r.secondaryPhone ? r.secondaryPhone.trim() : null,
        gender: r.gender || null,
        dateOfBirth: toDate(r.dateOfBirth),
        address: r.address || null,
        education: r.education || null,
        churchServiceRole: r.churchServiceRole || null,
        churchParish: r.churchParish || null,
        program: r.program || null,
        applicationTerm: r.applicationTerm || null,
        applicationId: r.applicationId ? r.applicationId.trim() : null,
        status: toStatus(r.applicationStatus),
        source: "CSV_IMPORT" as const,
      };

      if (data.applicationId) {
        const existing = await prisma.student.findUnique({
          where: { applicationId: data.applicationId },
          select: { id: true },
        });
        if (existing) {
          await prisma.student.update({
            where: { id: existing.id },
            data,
          });
          updated++;
        } else {
          await prisma.student.create({ data });
          created++;
        }
      } else {
        await prisma.student.create({ data });
        created++;
      }
    }

    const total = await prisma.student.count();
    console.log(
      `Done: ${created} created, ${updated} updated. Total students in DB: ${total}.`
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
