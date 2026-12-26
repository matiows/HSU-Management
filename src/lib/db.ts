import { Prisma, PrismaClient } from "@prisma/client";

// Reuse one client across hot reloads in development
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}

/**
 * Everything `read` loads is from one moment. Prisma loads a list and what belongs to its rows (their
 * student, their course) with separate queries: without this, a student who cancels in between makes
 * the whole page fail ("Inconsistent query result"). For reading only.
 */
export function readAtOnce<T>(read: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return db.$transaction(read, { isolationLevel: "RepeatableRead" });
}
