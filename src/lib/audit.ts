import { Prisma, type PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";

export type StaffChange = {
  staffUserId: string;
  action: string;
  entityType: string;
  /** Leave out when the record is created inside the change; return it from `apply` instead. */
  entityId?: string;
};

export type ChangeOutcome<T> = {
  before: unknown;
  after: unknown;
  result: T;
  entityId?: string;
};

function toJson(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value === null || value === undefined) return Prisma.DbNull;
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/**
 * Runs a staff change and records it in the audit history in one transaction:
 * if either fails, neither is saved.
 */
export async function auditedChange<T>(
  change: StaffChange,
  apply: (tx: Prisma.TransactionClient) => Promise<ChangeOutcome<T>>,
  client: PrismaClient = db,
): Promise<T> {
  return client.$transaction((tx) => auditedChangeIn(tx, change, apply));
}

/** Same as `auditedChange`, inside a transaction that is already open. */
export async function auditedChangeIn<T>(
  tx: Prisma.TransactionClient,
  change: StaffChange,
  apply: (tx: Prisma.TransactionClient) => Promise<ChangeOutcome<T>>,
): Promise<T> {
  const { before, after, result, entityId } = await apply(tx);
  const id = entityId ?? change.entityId;
  if (!id) throw new Error("auditedChange: no entityId for the audit entry.");
  await tx.auditEntry.create({
    data: { ...change, entityId: id, before: toJson(before), after: toJson(after) },
  });
  return result;
}
