import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Mamat Virtual Office · Affiliate Threads",
  description: "Kantor Virtual AI untuk Kurasi & Copywriting Shopee Affiliate di Threads",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id">
      <body className="antialiased min-h-screen">{children}</body>
    </html>
  );
}
