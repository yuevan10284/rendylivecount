import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Live Stripe Metrics",
  description: "Real-time MRR and subscriber counter",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-[#0a0a0f] text-white antialiased">{children}</body>
    </html>
  );
}
