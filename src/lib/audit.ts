import { Prisma, type PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";

export type StaffChange = {
  staffUserId: string;
  action: string;
  entityType: string;
  entityId: string;
};

export type ChangeOutcome<T> = {
  before: unknown;
  after: unknown;
  result: T;
};

function toJson(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value === null || value === undefined) return Prisma.DbNull;
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/**
 * Runs a staff change and writes its audit entry in one transaction:
 * either both are saved or neither is.
 */
export async function auditedChange<T>(
  change: StaffChange,
  apply: (tx: Prisma.TransactionClient) => Promise<ChangeOutcome<T>>,
  client: PrismaClient = db,
): Promise<T> {
  return client.$transaction(async (tx) => {
    const { before, after, result } = await apply(tx);
    await tx.auditEntry.create({
      data: { ...change, before: toJson(before), after: toJson(after) },
    });
    return result;
  });
}
