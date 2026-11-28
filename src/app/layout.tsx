import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "DopamiNETTO — faktury pod kontrolą",
  description: "Prywatny panel do przygotowywania szkiców faktur, zarządzania kontrahentami i archiwum dokumentów.",
  applicationName: "DopamiNETTO",
  icons: { icon: "/dopaminetto-logo.png" },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pl" suppressHydrationWarning>
      <body className="antialiased">{children}</body>
    </html>
  );
}
