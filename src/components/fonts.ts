import localFont from "next/font/local";

/*
 * Noto Sans Ethiopic, from `src/fonts/` so that a build never depends on Google. As Google does, it is
 * cut into parts and a browser only loads the letters a page has. All parts have one family name; where
 * two have the same letter, the last one here counts. The options must be written out: Next.js reads
 * them without running this file.
 */

/** Used by its family name, through `ethiopic`. */
export const ethiopicLetters = localFont({
  src: "../fonts/noto-sans-ethiopic-ethiopic.woff2",
  weight: "100 900",
  style: "normal",
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "Noto Sans Ethiopic" },
    { prop: "unicode-range", value: "U+030E, U+1200-1399, U+2D80-2DDE, U+AB01-AB2E, U+1E7E0-1E7E6, U+1E7E8-1E7EB, U+1E7ED-1E7EE, U+1E7F0-1E7FE" },
  ],
});

/** Letters with less common accents. Used by its family name, through `ethiopic`. */
export const accentedLetters = localFont({
  src: "../fonts/noto-sans-ethiopic-latin-ext.woff2",
  weight: "100 900",
  style: "normal",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "Noto Sans Ethiopic" },
    { prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" },
  ],
});

/** The student-page font (Amharic and Latin letters). */
export const ethiopic = localFont({
  src: "../fonts/noto-sans-ethiopic-latin.woff2",
  weight: "100 900",
  style: "normal",
  declarations: [
    { prop: "font-family", value: "Noto Sans Ethiopic" },
    { prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" },
  ],
});
