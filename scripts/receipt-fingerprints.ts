import { db } from "../src/lib/db";
import { fileFingerprint } from "../src/lib/storage";
import { createAdminClient } from "../src/lib/supabase";

/**
 * Works out the fingerprint (`StoredFile.sha256`) of receipts that came in without one, from their
 * stored files, and with `write` fills in that one column. It never changes or deletes a file, and
 * leaves a fingerprint that is already there. What it says never holds a name: a file's path has the
 * student's, so a receipt is named by its page for staff. `failed`: how many files couldn't be read.
 */
export async function fillFingerprints({
  write,
  say,
}: {
  write: boolean;
  say: (line: string) => unknown;
}): Promise<{ failed: number }> {
  const receipts = { kind: "PAYMENT_RECEIPT" } as const;
  const [total, missing] = await Promise.all([
    db.storedFile.count({ where: receipts }),
    db.storedFile.findMany({
      where: { ...receipts, sha256: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, bucket: true, path: true, sizeBytes: true, payment: { select: { id: true } } },
    }),
  ]);
  await say(`${count(total, "receipt")} on file, ${missing.length} without a fingerprint.`);
  if (missing.length === 0) {
    await say("Nothing to do.");
    return { failed: 0 };
  }

  const storage = createAdminClient().storage;
  let filled = 0;
  let failed = 0;
  for (const file of missing) {
    const receipt = file.payment ? `/payments/receipts/${file.payment.id}` : `Stored file ${file.id}`;
    const { data, error } = await storage.from(file.bucket).download(file.path);
    const bytes = data && !error ? Buffer.from(await data.arrayBuffer()) : null;
    if (!bytes || bytes.length !== file.sizeBytes) {
      if ((await db.storedFile.count({ where: { id: file.id } })) === 0) {
        await say(`${receipt}: gone meanwhile, the registration was cancelled`);
        continue;
      }
      failed++;
      await say(`${receipt}: SKIPPED, its file ${bytes ? "isn't the size it was when it came in" : "can't be read"}`);
      continue;
    }
    if (!write) {
      filled++;
      await say(`${receipt}: can be filled in`);
      continue;
    }
    const updated = await db.storedFile.updateMany({ where: { id: file.id, sha256: null }, data: { sha256: fileFingerprint(bytes) } });
    filled += updated.count;
    await say(`${receipt}: ${updated.count ? "filled in" : "filled in meanwhile"}`);
  }

  await say(
    write
      ? `Filled in ${count(filled, "fingerprint")}.`
      : `Nothing was written. Run it again with --write to fill in ${count(filled, "fingerprint")}.`,
  );
  if (failed > 0) {
    await say(
      failed === 1
        ? "1 receipt was SKIPPED, see above. It stays without a fingerprint, so nobody is warned about it."
        : `${failed} receipts were SKIPPED, see above. They stay without a fingerprint, so nobody is warned about them.`,
    );
  }
  return { failed };
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
