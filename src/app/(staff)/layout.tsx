import type { Metadata } from "next";
import localFont from "next/font/local";
import "../globals.css";
import { COLLEGE_NAME } from "@/components/brand";

const geistSans = localFont({
  src: "../fonts/GeistVF.woff",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: `${COLLEGE_NAME} staff`,
};

export default function StaffLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${geistSans.className} antialiased`}>{children}</body>
    </html>
  );
}
