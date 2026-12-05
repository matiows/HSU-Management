// Student-facing text in Amharic. en.ts must have exactly the same keys.
export const am = {
  site: {
    name: "ቅዱስ ፊልጶስ ኮሌጅ",
    parent: "Holy Sophia University",
  },
  languageSwitch: "English",
  forms: {
    notOpenYet: "ይህ ቅጽ ገና አልተከፈተም።",
  },
  pages: {
    registerNew: { title: "የአዲስ ተማሪ ምዝገባ" },
    registerExisting: { title: "የነባር ተማሪ ምዝገባ" },
    scholarship: { title: "የነፃ ትምህርት ዕድል ማመልከቻ" },
    lateSubmission: { title: "ዘግይቶ የሚቀርብ ሥራ" },
  },
};

export type Messages = typeof am;
