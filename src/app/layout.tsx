import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const sans = Inter({
  variable: "--font-sans",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "TAK Ticket",
  description: "Quản lý vé — bán, phát hành, soát cổng",
};

// Áp theme đã lưu trước khi paint để tránh nháy sáng/tối.
const themeInit = `try{var t=localStorage.getItem("tak_theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      </head>
      <body className={`${sans.variable} antialiased`}>{children}</body>
    </html>
  );
}
