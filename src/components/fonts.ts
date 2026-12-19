import { Noto_Sans_Ethiopic } from "next/font/google";

/** The student-page font (Amharic and Latin letters). */
export const ethiopic = Noto_Sans_Ethiopic({
  subsets: ["ethiopic", "latin"],
  display: "swap",
});
