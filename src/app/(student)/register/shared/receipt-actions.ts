"use server";

import { randomUUID } from "node:crypto";
import { extensionForReceiptMime, isReceiptTempPath, receiptTempPath } from "@/lib/file-rules";
import { validateReceiptFile } from "@/lib/payment-display-rules";
import { fail, ok, type Result } from "@/lib/result";
import { createTempUploadUrl, storageBucket } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase";

// Receipt temp uploads, shared by the New and Existing forms.

export type TempReceiptUpload = {
  signedUrl: string;
  token: string;
  path: string;
  bucket: string;
  expiresInSeconds: number;
};

/** Mint a 2h signed upload URL into `tmp/` for a receipt on step 2. */
export async function createReceiptTempUploadAction(input: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}): Promise<Result<TempReceiptUpload>> {
  const validated = validateReceiptFile({ mimeType: input.mimeType, sizeBytes: input.sizeBytes });
  if (!validated.ok) return fail(validated.error);

  const ext = extensionForReceiptMime(validated.value.mimeType);
  const path = receiptTempPath(randomUUID(), ext);
  const signed = await createTempUploadUrl(path);
  if (!signed.ok) return signed;

  return ok({
    signedUrl: signed.value.signedUrl,
    token: signed.value.token,
    path: signed.value.path,
    bucket: storageBucket(),
    expiresInSeconds: signed.value.expiresInSeconds,
  });
}

/** Best-effort remove of an abandoned temp object when the student clicks Remove. */
export async function removeReceiptTempAction(tempPath: string): Promise<Result> {
  if (!isReceiptTempPath(tempPath)) return fail("Invalid temp path.");
  const { error } = await createAdminClient().storage.from(storageBucket()).remove([tempPath]);
  if (error) return fail(error.message);
  return ok(undefined);
}
