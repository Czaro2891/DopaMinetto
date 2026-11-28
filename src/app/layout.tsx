import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "MAGDALENA KSEF AI — faktury pod kontrolą",
  description: "Prywatny panel do przygotowywania szkiców faktur, zarządzania kontrahentami i archiwum dokumentów.",
  applicationName: "MAGDALENA KSEF AI",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pl" suppressHydrationWarning>
      <body className="antialiased">{children}</body>
    </html>
  );
}
