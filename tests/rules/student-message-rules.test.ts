import { describe, expect, it } from "vitest";
import { isMessageKind, messageTexts } from "@/lib/staff-message-texts";
import {
  ASKED_TO_PAY,
  alreadyToldText,
  lastTold,
  mailtoHref,
  receiptMessageKind,
  receiptToldText,
  toldOfDecline,
  toldText,
} from "@/lib/student-message-rules";

/** Slice 7 ticket 02: the messages staff send to a student (texts approved by the owner, 26 Dec 2026). */

const facts = {
  name: "Mulu Bekele Ayele",
  courseNameAm: "ሳይንስ እና ሃይማኖት",
  courseNameEn: "Science and Religion",
  termLabel: "2026-2027: Spring 1 (1-2/2027)",
  amountDue: 1600,
  link: "https://college.example/register/payment/s3cret_-x",
  reason: null,
};

describe("message 4: no scholarship found", () => {
  const { am, en } = messageTexts("noScholarship", facts);

  it("in Amharic, with name, course, term, amount and link filled in", () => {
    expect(am).toEqual({
      subject: "የኮርስ ክፍያ · St. Philip College",
      body:
        "ሰላም Mulu Bekele Ayele፣ ለሳይንስ እና ሃይማኖት (2026-2027: Spring 1 (1-2/2027)) ስኮላርሺፕ እንዳለዎት ገልጸዋል፣ ነገር ግን በመዝገባችን ላይ አላገኘነውም። " +
        "ምዝገባዎ እንዲቀጥል 1,600 ብር ከፍለው የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ https://college.example/register/payment/s3cret_-x ስህተት ከመሰለዎት ያነጋግሩን።",
    });
  });

  it("in English", () => {
    expect(en).toEqual({
      subject: "Course payment · St. Philip College",
      body:
        "Hello Mulu Bekele Ayele, you told us you have a scholarship for Science and Religion (2026-2027: Spring 1 (1-2/2027)), " +
        "but we couldn't find it in our records. To continue your registration, pay 1,600 birr and upload a receipt screenshot " +
        "with this link: https://college.example/register/payment/s3cret_-x If you think this is a mistake, contact us.",
    });
  });

  it("a name that looks like a placeholder or a replacement pattern stays as it is", () => {
    const { en: odd } = messageTexts("noScholarship", { ...facts, name: "{link} $& $1" });
    expect(odd.body.startsWith("Hello {link} $& $1, you told us")).toBe(true);
  });
});

describe("message 4 for a student who has or had a scholarship (owner, 30 Dec 2026)", () => {
  it("word for word, in both languages: it doesn't cover this course", () => {
    const { am, en } = messageTexts("scholarshipDoesntCover", facts);
    expect(am).toEqual({
      subject: "የኮርስ ክፍያ · St. Philip College",
      body:
        "ሰላም Mulu Bekele Ayele፣ የሳይንስ እና ሃይማኖት (2026-2027: Spring 1 (1-2/2027)) ክፍያዎ በስኮላርሺፕዎ አይሸፈንም። " +
        "ምዝገባዎ እንዲቀጥል 1,600 ብር ከፍለው የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ https://college.example/register/payment/s3cret_-x ስህተት ከመሰለዎት ያነጋግሩን።",
    });
    expect(en).toEqual({
      subject: "Course payment · St. Philip College",
      body:
        "Hello Mulu Bekele Ayele, your scholarship doesn't cover Science and Religion (2026-2027: Spring 1 (1-2/2027)). " +
        "To continue your registration, pay 1,600 birr and upload a receipt screenshot with this link: " +
        "https://college.example/register/payment/s3cret_-x If you think this is a mistake, contact us.",
    });
  });
});

describe("message 1: the receipt was approved", () => {
  it("word for word, in both languages", () => {
    const { am, en } = messageTexts("paymentApproved", facts);
    expect(am).toEqual({
      subject: "የኮርስ ክፍያ · St. Philip College",
      body: "ሰላም Mulu Bekele Ayele፣ ለሳይንስ እና ሃይማኖት (2026-2027: Spring 1 (1-2/2027)) የከፈሉት ክፍያ ተረጋግጧል። እናመሰግናለን።",
    });
    expect(en).toEqual({
      subject: "Course payment · St. Philip College",
      body: "Hello Mulu Bekele Ayele, your payment for Science and Religion (2026-2027: Spring 1 (1-2/2027)) is confirmed. Thank you.",
    });
  });
});

describe("message 2: the receipt was declined", () => {
  const start = {
    am: "ሰላም Mulu Bekele Ayele፣ ለሳይንስ እና ሃይማኖት (2026-2027: Spring 1 (1-2/2027)) የላኩት የክፍያ ደረሰኝ ተቀባይነት አላገኘም።",
    en: "Hello Mulu Bekele Ayele, the receipt you sent for Science and Religion (2026-2027: Spring 1 (1-2/2027)) wasn't accepted.",
  };
  const end = {
    am: "አዲስ የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ https://college.example/register/payment/s3cret_-x",
    en: "Upload a new receipt screenshot with this link: https://college.example/register/payment/s3cret_-x",
  };

  it.each([
    [
      "lessThanFee",
      "የተከፈለው መጠን ከኮርሱ ክፍያ ያነሰ ነው። የቀረውን ከፍለው የዚያን ደረሰኝ ይጫኑ።",
      "The amount is less than the fee. Pay the rest and upload that receipt.",
    ],
    ["unreadable", "ደረሰኙ በግልጽ አይነበብም።", "The receipt can't be read clearly."],
    ["notAReceipt", "የተጫነው ፋይል የክፍያ ደረሰኝ አይደለም።", "The file isn't a payment receipt."],
    ["notArrived", "ክፍያው ወደ ሂሳባችን አልገባም።", "The payment hasn't reached our account."],
  ] as const)("with the ready reason %s, each language in its own words", (reason, am, en) => {
    const texts = messageTexts("paymentDeclined", { ...facts, reason });
    expect(texts.am.body).toBe(`${start.am} ምክንያት፦ ${am} ${end.am}`);
    expect(texts.en.body).toBe(`${start.en} Reason: ${en} ${end.en}`);
  });

  it("without a ready reason, the sentence about the reason is left out", () => {
    const texts = messageTexts("paymentDeclined", facts);
    expect(texts.am.body).toBe(`${start.am} ${end.am}`);
    expect(texts.en.body).toBe(`${start.en} ${end.en}`);
  });
});

describe("message 3: not paid yet", () => {
  it("word for word, in both languages", () => {
    const { am, en } = messageTexts("notPaidYet", facts);
    expect(am).toEqual({
      subject: "የኮርስ ክፍያ · St. Philip College",
      body:
        "ሰላም Mulu Bekele Ayele፣ ለሳይንስ እና ሃይማኖት (2026-2027: Spring 1 (1-2/2027)) ተመዝግበዋል፣ ክፍያዎ ግን ገና አልደረሰንም። " +
        "1,600 ብር ከፍለው የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ https://college.example/register/payment/s3cret_-x",
    });
    expect(en).toEqual({
      subject: "Course payment · St. Philip College",
      body:
        "Hello Mulu Bekele Ayele, you're registered for Science and Religion (2026-2027: Spring 1 (1-2/2027)), " +
        "but we haven't received your payment yet. Pay 1,600 birr and upload a receipt screenshot with this link: " +
        "https://college.example/register/payment/s3cret_-x",
    });
  });
});

describe("message 6: the registration was cancelled by staff", () => {
  it("word for word, in both languages; about the course, so without a link, an amount or a reason", () => {
    const { am, en } = messageTexts("registrationCancelled", { ...facts, link: "", amountDue: 0 });
    expect(am).toEqual({
      subject: "ሳይንስ እና ሃይማኖት · St. Philip College",
      body: "ሰላም Mulu Bekele Ayele፣ ለሳይንስ እና ሃይማኖት (2026-2027: Spring 1 (1-2/2027)) ያደረጉት ምዝገባ ተሰርዟል። ጥያቄ ካለዎት ያነጋግሩን።",
    });
    expect(en).toEqual({
      subject: "Science and Religion · St. Philip College",
      body:
        "Hello Mulu Bekele Ayele, your registration for Science and Religion (2026-2027: Spring 1 (1-2/2027)) has been cancelled. " +
        "If you have any questions, contact us.",
    });
  });
});

describe("message 5: enrolled on HSU (approved 26 Dec 2026)", () => {
  const start = {
    am: "ሰላም Mulu Bekele Ayele፣ ለሳይንስ እና ሃይማኖት (2026-2027: Spring 1 (1-2/2027)) በHSU ተመዝግበዋል።",
    en: "Hello Mulu Bekele Ayele, you're enrolled in Science and Religion (2026-2027: Spring 1 (1-2/2027)) on HSU.",
  };
  const starts = { am: "ኮርሱ በ4 Jan 2027 ይጀምራል።", en: "The course starts on 4 Jan 2027." };
  const signIn = { am: "ኮርሱን ለማግኘት በዚህ ሊንክ ይግቡ፦", en: "Sign in here to find it:" };
  const newToHsu = {
    am: "HSU username-ዎን፣ እንዲሁም password የሚፈጥሩበትን ሊንክ በኢሜይል ልኮልዎታል። እባክዎ ኢሜይልዎን ይመልከቱ፣ spam ውስጥም ይፈልጉ። ከዚያ ኮርሱን ለማግኘት በዚህ ሊንክ ይግቡ፦",
    en: "HSU has emailed you your username and a link to create your password. Please check your email, including the spam folder. Then sign in here to find your course:",
  };
  const site = "https://learn.holysophia.net";
  const LANGS = ["am", "en"] as const;

  it.each(LANGS)("%s: word for word, with the start date while the term hasn't started", (lang) => {
    const { body } = messageTexts("enrolledOnHsu", { ...facts, startDate: "4 Jan 2027" })[lang];
    expect(body).toBe(`${start[lang]} ${starts[lang]} ${signIn[lang]} ${site}`);
  });

  it.each(LANGS)("%s: without the sentence about the start once the term has started", (lang) => {
    expect(messageTexts("enrolledOnHsu", facts)[lang].body).toBe(`${start[lang]} ${signIn[lang]} ${site}`);
  });

  it.each(LANGS)("%s: the longer one for a student who is new to HSU, before and after the start", (lang) => {
    const longer = { ...facts, newToHsu: true };
    expect(messageTexts("enrolledOnHsu", { ...longer, startDate: "4 Jan 2027" })[lang].body).toBe(
      `${start[lang]} ${starts[lang]} ${newToHsu[lang]} ${site}`,
    );
    expect(messageTexts("enrolledOnHsu", longer)[lang].body).toBe(`${start[lang]} ${newToHsu[lang]} ${site}`);
  });

  it("isn't about a payment, so its subject is the course", () => {
    const { am, en } = messageTexts("enrolledOnHsu", facts);
    expect(am.subject).toBe("ሳይንስ እና ሃይማኖት · St. Philip College");
    expect(en.subject).toBe("Science and Religion · St. Philip College");
  });

  it("the other messages know nothing of a start date or HSU", () => {
    for (const kind of ["paymentApproved", "paymentDeclined", "notPaidYet", "noScholarship", "registrationCancelled", "scholarshipApproved"] as const) {
      expect(messageTexts(kind, { ...facts, startDate: "4 Jan 2027", newToHsu: true })).toEqual(messageTexts(kind, facts));
    }
  });
});

describe("which message a reviewed receipt offers", () => {
  const approved = { status: "APPROVED", newest: true, paymentStatus: "APPROVED" } as const;
  const declined = { status: "DECLINED", newest: true, paymentStatus: "DECLINED" } as const;

  it("message 1 after an approval, 2 after a decline, none while it waits", () => {
    expect(receiptMessageKind(approved)).toBe("paymentApproved");
    expect(receiptMessageKind(declined)).toBe("paymentDeclined");
    expect(receiptMessageKind({ status: "PENDING", newest: true, paymentStatus: "PENDING_REVIEW" })).toBeNull();
  });

  it("none once the situation changed", () => {
    // A new receipt came in, was declined too, or was approved.
    expect(receiptMessageKind({ ...declined, newest: false, paymentStatus: "PENDING_REVIEW" })).toBeNull();
    expect(receiptMessageKind({ ...declined, newest: false })).toBeNull();
    expect(receiptMessageKind({ ...declined, newest: false, paymentStatus: "APPROVED" })).toBeNull();
    // "I already have a scholarship" was ticked since, or that was answered with its own message.
    expect(receiptMessageKind({ ...declined, paymentStatus: "AWAITING_SCHOLARSHIP" })).toBeNull();
    expect(receiptMessageKind({ ...declined, paymentStatus: "NOT_SUBMITTED" })).toBeNull();
    // Covered by a scholarship (Slice 8).
    expect(receiptMessageKind({ ...approved, paymentStatus: "COVERED_BY_SCHOLARSHIP" })).toBeNull();
    expect(receiptMessageKind({ ...declined, paymentStatus: "COVERED_BY_SCHOLARSHIP" })).toBeNull();
  });
});

describe("told or not told yet", () => {
  const at = (time: string) => new Date(`2027-01-03T${time}:00.000Z`);
  const sent = (kind: string, createdAt: Date, name = "Sara Test") => ({ kind, createdAt, staffUser: { name } });

  it("reads the day in Addis Ababa and who did it", () => {
    expect(toldText(null)).toBe("Not told yet");
    expect(toldText({ at: at("08:00"), by: "Sara Test" })).toBe("Message: 3 Jan by Sara Test");
    expect(toldText({ at: at("21:30"), by: "Sara Test" })).toBe("Message: 4 Jan by Sara Test"); // 12:30 AM there
    expect(alreadyToldText({ at: at("08:00"), by: "Sara Test" })).toBe(
      "The student was already told on 3 Jan, by Sara Test, that this receipt wasn't accepted.",
    );
  });

  it("takes the last message of that kind", () => {
    const messages = [sent("paymentDeclined", at("08:00"), "First"), sent("paymentDeclined", at("10:00"), "Last"), sent("paymentDeclined", at("09:00"), "Middle")];
    expect(lastTold(messages, "paymentDeclined")).toEqual({ at: at("10:00"), by: "Last" });
    expect(lastTold([], "paymentDeclined")).toBeNull();
  });

  it("of several kinds, takes the last of any: whatever asked them to pay", () => {
    const messages = [
      sent("noScholarship", at("08:00"), "Link"),
      sent("notPaidYet", at("09:00"), "Reminder"),
      sent("enrolledOnHsu", at("10:00"), "Not about paying"),
    ];
    expect(ASKED_TO_PAY).toEqual(["notPaidYet", "noScholarship", "scholarshipDoesntCover", "paymentDeclined", "scholarshipDeclined"]);
    expect(lastTold(messages, ASKED_TO_PAY)).toEqual({ at: at("09:00"), by: "Reminder" });
    expect(lastTold([...messages, sent("paymentDeclined", at("11:00"), "Declined")], ASKED_TO_PAY)).toEqual({ at: at("11:00"), by: "Declined" });
    expect(lastTold([messages[2]], ASKED_TO_PAY)).toBeNull();
  });

  it("a message about something else, or about an earlier review, doesn't count", () => {
    const messages = [sent("paymentDeclined", at("08:00"))];
    expect(lastTold(messages, "paymentApproved")).toBeNull();
    // Declined, told, put back to review and declined again at 09:00.
    expect(lastTold(messages, "paymentDeclined", at("09:00"))).toBeNull();
    expect(lastTold(messages, "paymentDeclined", at("08:00"))).not.toBeNull();
  });

  it("told of a decline, unless they heard since that the payment is confirmed (an approval that was undone)", () => {
    const declined = sent("paymentDeclined", at("08:00"), "Decliner");
    expect(toldOfDecline([])).toBeNull();
    expect(toldOfDecline([declined, sent("enrolledOnHsu", at("09:00"))])).toEqual({ at: at("08:00"), by: "Decliner" });
    expect(toldOfDecline([sent("paymentApproved", at("09:00")), declined])).toBeNull();
    // Declined again after that, and told again.
    expect(toldOfDecline([sent("paymentApproved", at("07:00")), declined])).toEqual({ at: at("08:00"), by: "Decliner" });
  });

  it("a row in Reviewed: told, not told yet, or nothing left to tell", () => {
    const reviewedAt = at("07:00");
    const declined = { status: "DECLINED", newest: true, paymentStatus: "DECLINED", reviewedAt } as const;
    const superseded = { ...declined, newest: false, paymentStatus: "PENDING_REVIEW" } as const;
    const told = [sent("paymentDeclined", at("08:00"))];
    expect(receiptToldText(declined, [])).toBe("Not told yet");
    expect(receiptToldText(declined, told)).toBe("Message: 3 Jan by Sara Test");
    expect(receiptToldText({ ...declined, reviewedAt: at("09:00") }, told)).toBe("Not told yet");
    expect(receiptToldText(superseded, told)).toBe("Message: 3 Jan by Sara Test");
    expect(receiptToldText(superseded, [])).toBeNull(); // they sent a new receipt: nothing to tell any more
    const approved = { status: "APPROVED", newest: true, paymentStatus: "APPROVED", reviewedAt } as const;
    expect(receiptToldText(approved, told)).toBe("Not told yet");
    expect(receiptToldText(approved, [sent("paymentApproved", at("08:00"))])).toBe("Message: 3 Jan by Sara Test");
    expect(receiptToldText({ status: "PENDING", newest: true, paymentStatus: "PENDING_REVIEW", reviewedAt: null }, told)).toBeNull();
  });

  it("only knows the messages that exist", () => {
    expect(["paymentApproved", "paymentDeclined", "notPaidYet", "noScholarship", "enrolledOnHsu", "registrationCancelled"].every(isMessageKind)).toBe(true);
    for (const other of ["", "toString", "__proto__", "subject", "lessThanFee"]) expect(isMessageKind(other), other).toBe(false);
  });
});

describe("opening a message in the email app", () => {
  /** Reads a mailto address the way an email app does (RFC 6068). */
  function read(href: string) {
    const [, to, query] = /^mailto:([^?]*)\?(.*)$/.exec(href)!;
    const fields = Object.fromEntries(query.split("&").map((part) => part.split("=").map(decodeURIComponent)));
    return { to: decodeURIComponent(to), ...fields };
  }

  it("keeps the address, the subject and the text, Amharic included", () => {
    const { am } = messageTexts("noScholarship", facts);
    const href = mailtoHref("mulu@example.com", am);
    expect(href.startsWith("mailto:mulu@example.com?subject=")).toBe(true);
    expect(href).toMatch(/^[\x21-\x7e]+$/); // only plain characters, no spaces
    expect(read(href)).toEqual({ to: "mulu@example.com", subject: am.subject, body: am.body });
  });

  it("text can't add fields or another address, and spaces are never sent as +", () => {
    const href = mailtoHref("a+b&c?d@example.com", { subject: "1 & 2 = 3?", body: "x&bcc=other@example.com #end 50%" });
    expect(href).not.toContain("+");
    expect(read(href)).toEqual({
      to: "a+b&c?d@example.com",
      subject: "1 & 2 = 3?",
      body: "x&bcc=other@example.com #end 50%",
    });
  });

  it("lines staff add themselves arrive as lines", () => {
    expect(mailtoHref("a@example.com", { subject: "s", body: "one\ntwo\r\nthree" })).toContain("body=one%0D%0Atwo%0D%0Athree");
  });
});
