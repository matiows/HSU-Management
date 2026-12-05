import type { Metadata } from "next";
import { IBM_Plex_Sans } from "next/font/google";
import "../globals.css";
import { COLLEGE_NAME } from "@/components/brand";

const plex = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-staff",
  display: "swap",
});

export const metadata: Metadata = {
  title: `${COLLEGE_NAME} staff`,
};

export default function StaffLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={plex.variable}>
      <body className="font-staff text-13 antialiased">{children}</body>
    </html>
  );
}
