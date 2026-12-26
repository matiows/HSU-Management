import { describe, expect, it } from "vitest";
import { mailtoHref, messageTexts } from "@/lib/student-message-rules";

/** Slice 7 ticket 02: the messages staff send to a student (texts approved by the owner, 26 Dec 2026). */

const facts = {
  name: "Mulu Bekele Ayele",
  courseNameAm: "ሳይንስ እና ሃይማኖት",
  courseNameEn: "Science and Religion",
  termLabel: "2026-2027: Spring 1 (1-2/2027)",
  amountDue: 1600,
  link: "https://college.example/register/payment/s3cret_-x",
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
