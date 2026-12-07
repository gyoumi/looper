import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Figtree, Fraunces } from "next/font/google";
import "./globals.css";

const sans = Figtree({
  subsets: ["latin"],
  variable: "--looper-font",
});

const serif = Fraunces({
  subsets: ["latin"],
  variable: "--looper-serif",
});

export const metadata: Metadata = {
  title: "Looper",
  description: "Local Cursor chat loop helper.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${sans.variable} ${serif.variable}`}>{children}</body>
    </html>
  );
}
