import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        muted: "var(--muted)",
        border: "var(--border)",
        brand: "var(--brand)",
        "brand-deep": "var(--brand-deep)",
        "brand-foreground": "var(--brand-foreground)",
        gold: "var(--gold)",
        "gold-deep": "var(--gold-deep)",
        danger: "var(--danger)",
        success: "var(--success)",
        canvas: "var(--canvas)",
        line: "var(--line)",
        faint: "var(--faint)",
        hover: "var(--hover)",
      },
      // Staff site type scale (px): small, dense dashboard text.
      fontSize: {
        "11": ["11px", "16px"],
        "12": ["12px", "16px"],
        "13": ["13px", "20px"],
        "15": ["15px", "22px"],
        "20": ["20px", "28px"],
      },
      fontFamily: {
        staff: ["var(--font-staff)", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
export default config;
