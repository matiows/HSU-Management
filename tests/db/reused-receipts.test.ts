import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { editExistingFormByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { ensurePrivateBucket } from "@/lib/storage";
import {
  HEIC_BYTES,
  createCatalog,
  createTermWith,
  otherFile,
  receipt,
  storedBytes,
  type Courses,
  type Upload,
} from "./existing-helpers";
import { db, resetDatabase } from "./helpers";
import {
  declined,
  existingForm,
  linkSent,
  load,
  newForm,
  nextNow,
  sendReceipt,
  type Term,
} from "./registered-helpers";

/** Slice 7 ticket 07: a receipt that was already used, and a course the student chose with nothing on file. */

assertLocalSupabase(process.env);

let courses: Courses;
let term: Term;
let nextTerm: Term;
const place = () => ({ term, courses });

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
  const every = [courses.bible.id, courses.science.id, courses.apologetics.id];
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-reused)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 2 (test-reused)", startsOn: "2027-03-01" });
});

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const receiptsOf = async (registrationId: string) => (await load(registrationId))!.payments;

describe("every way a receipt comes in stores the fingerprint of the file that is stored", () => {
  const WAYS: Record<string, (upload: Upload) => Promise<string>> = {
    "the New form": async (upload) => (await newForm(place(), { upload })).registrationId,
    "the Existing form": async (upload) => (await existingForm(place(), { upload })).registrationId,
    "the Existing form's edit link, unticking the scholarship": async (upload) => {
      const { editToken, registrationId } = await existingForm(place(), { claims: true, withReceipt: false });
      const edit = { termId: term.id, courseId: courses.science.id, hasScholarship: false };
      expect(await editExistingFormByToken(editToken, { ...edit, ...(await receipt(upload)) }, nextNow())).toEqual({ ok: true });
      return registrationId;
    },
    "the payment page, after a decline (New form)": async (upload) => {
      const { paymentToken, registrationId } = await declined(place(), "new");
      expect(await sendReceipt(paymentToken, upload)).toEqual({ ok: true });
      return registrationId;
    },
    "the payment page, after a decline (Existing form)": async (upload) => {
      const { paymentToken, registrationId } = await declined(place(), "existing");
      expect(await sendReceipt(paymentToken, upload)).toEqual({ ok: true });
      return registrationId;
    },
    "the payment page, after staff sent the link": async (upload) => {
      const { paymentToken, registrationId } = await linkSent(place());
      expect(await sendReceipt(paymentToken, upload)).toEqual({ ok: true });
      return registrationId;
    },
  };

  it.each(Object.keys(WAYS))("%s", async (way) => {
    const bytes = otherFile();
    const { receiptFile } = (await receiptsOf(await WAYS[way]({ bytes }))).at(-1)!;
    expect(receiptFile.sha256).toBe(sha256(bytes));
    expect((await storedBytes(receiptFile.path)).equals(bytes)).toBe(true);
    expect(await db.storedFile.count({ where: { sha256: null } })).toBe(0);
  });

  it("an iPhone picture sent twice becomes the same JPEG, to the last byte, with the real converter", async () => {
    const [first, second] = [await newForm(place(), { upload: { heic: true } }), await existingForm(place(), { upload: { heic: true } })];
    const files = [];
    for (const { registrationId } of [first, second]) files.push((await receiptsOf(registrationId))[0].receiptFile);
    const [one, two] = await Promise.all(files.map((file) => storedBytes(file.path)));

    expect(one.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff])); // a JPEG, not the picture as it was sent
    expect(one.equals(two)).toBe(true);
    expect(files.map((file) => file.sha256)).toEqual([sha256(one), sha256(one)]);
    expect(files[0].sha256).not.toBe(sha256(HEIC_BYTES));
  });
});
