import type { Metadata } from "next";
import "./globals.css";
import { NotFoundPage } from "@/components/not-found-page";
import { getMessages } from "@/i18n";

export const metadata: Metadata = {
  title: `${getMessages("am").notFoundPage.heading} ${getMessages("en").notFoundPage.heading}`,
};

/** Any address no page matches. Replaces the root layouts, so it draws its own <html>. */
export default function GlobalNotFound() {
  return (
    <html lang="am">
      <body className="antialiased">
        <NotFoundPage />
      </body>
    </html>
  );
}
