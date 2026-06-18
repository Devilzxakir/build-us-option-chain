import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "US Stock Market Option Chain - Live Options Data",
  description: "Live US stock market option chain with PCR, Open Interest analysis, support/resistance levels from Yahoo Finance",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="bg-slate-100 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
