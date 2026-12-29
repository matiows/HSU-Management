import type { Metadata } from "next";
import "../globals.css";
import { COLLEGE_NAME } from "@/components/brand";
import { plex } from "@/components/staff-font";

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
