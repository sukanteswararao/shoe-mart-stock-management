import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Shoe Mart Ledger — Inventory & POS",
  description:
    "Fast mobile footwear inventory management with camera barcode scanning, label OCR, single-row article grouping, dual pricing, and WhatsApp reports.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#F7F6F2",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Spline+Sans+Mono:wght@400;500;600;700&display=swap"
        />
      </head>
      <body className="min-h-full bg-[#F7F6F2] text-[#1C1B19] selection:bg-[#E9F3E9] selection:text-[#002111]">
        {children}
      </body>
    </html>
  );
}
