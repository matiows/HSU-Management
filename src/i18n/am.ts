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
  support: {
    heading: "እርዳታ ከፈለጉ",
    email: "ኢሜይል",
    phone: "ስልክ",
    telegram: "ቴሌግራም",
  },
  newForm: {
    closed: {
      body: "በአሁኑ ሰዓት ለአዲስ ተማሪዎች ምዝገባ ክፍት አይደለም። እርዳታ ከፈለጉ ከታች ያሉትን መገኛዎች ይጠቀሙ።",
    },
    steps: {
      basic: "መሰረታዊ መረጃ",
      course: "ኮርስ እና ጊዜ",
    },
    fields: {
      firstName: "ስም",
      middleName: "የአባት ስም",
      lastName: "የአያት ስም",
      phone: "ስልክ ቁጥር",
      email: "ኢሜይል",
      middleOrLastHint: "የአባት ስም ወይም የአያት ስም ቢያንስ አንዱ ያስፈልጋል።",
    },
    actions: {
      continue: "ቀጥል",
      back: "ተመለስ",
      submit: "አስገባ",
      submitting: "በመላክ ላይ…",
    },
    courseStep: {
      courseLabel: "ኮርስ",
      termLabel: "የትምህርት ጊዜ",
      termConfirm: "ለዚህ ክፍት የትምህርት ጊዜ ይመዘገባሉ።",
      pickTerm: "የትኛውን የትምህርት ጊዜ መመዝገብ ይፈልጋሉ?",
    },
    duplicate: {
      message:
        "ይህ ስልክ ወይም ኢሜይል አስቀድሞ ተመዝግቧል። የነባር ተማሪ ቅጽ ይጠቀሙ፣ ወይም እርዳታ ለማግኘት ያግኙን።",
      existingLink: "ወደ የነባር ተማሪ ቅጽ ይሂዱ",
    },
    errors: {
      firstName: "ስምዎን ያስገቡ።",
      middleOrLast: "የአባት ስም ወይም የአያት ስም ያስገቡ።",
      phone: "ቢያንስ 9 አሃዝ ያለው ስልክ ቁጥር ያስገቡ።",
      email: "ትክክለኛ ኢሜይል ያስገቡ።",
      term: "የትምህርት ጊዜ ይምረጡ።",
      generic: "አልተሳካም። እንደገና ይሞክሩ።",
    },
    thanks: {
      title: "እናመሰግናለን",
      received: "ምዝገባዎ ተቀብሏል። ማጠቃለያዎ ከታች ይገኛል።",
      readonly: "ይህ ምላሽ ከአሁን በኋላ አይስተካከልም። ማጠቃለያው ከታች ይገኛል።",
      cancelled: "ምዝገባዎ ተሰርዟል።",
      missing: "ይህ አገናኝ አያገለግልም ወይም ምዝገባው ተሰርዟል።",
      summary: {
        name: "ስም",
        phone: "ስልክ",
        email: "ኢሜይል",
        term: "የትምህርት ጊዜ",
        course: "ኮርስ",
      },
      editResponse: "ምላሽ አስተካክል",
      save: "አስቀምጥ",
      saving: "በማስቀመጥ ላይ…",
      cancel: "ምዝገባ ሰርዝ",
      cancelConfirmTitle: "ምዝገባው ይሰረዝ?",
      cancelConfirmBody: "ይህ ምዝገባ ይሰረዛል። ከፈለጉ በኋላ እንደገና መመዝገብ ይችላሉ።",
      cancelConfirm: "አዎ፣ ሰርዝ",
      cancelAbort: "አቁም",
      termStillOpen: "ክፍት የትምህርት ጊዜዎች",
      termClosedHint: "የመረጡት ጊዜ አሁን ክፍት አይደለም። መረጃ ማስተካከል ወይም መሰረዝ ይችላሉ።",
    },
  },
};

export type Messages = typeof am;
