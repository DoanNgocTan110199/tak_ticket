import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { PwaRegister } from "@/components/pwa-register";
import "./globals.css";

const sans = Inter({
  variable: "--font-sans",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const appName = process.env.NEXT_PUBLIC_APP_NAME || "TAK Ticket";
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;

export const metadata: Metadata = {
  ...(siteUrl ? { metadataBase: new URL(siteUrl) } : {}),
  title: { default: appName, template: `%s | ${appName}` },
  description: "Đặt vé online, thanh toán VietQR, nhận vé điện tử QR và soát cổng — bán, phát hành, quản lý vé.",
  applicationName: appName,
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  appleWebApp: { capable: true, title: appName, statusBarStyle: "default" },
  openGraph: {
    title: appName,
    description: "Đặt vé online, thanh toán VietQR, nhận vé điện tử QR vào cổng.",
    type: "website",
    locale: "vi_VN",
    siteName: appName,
  },
};

export const viewport: Viewport = {
  themeColor: "#0e7c5b",
  width: "device-width",
  initialScale: 1,
};

// Áp theme đã lưu trước khi paint để tránh nháy sáng/tối.
const themeInit = `try{var t=localStorage.getItem("tak_theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      </head>
      <body className={`${sans.variable} antialiased`}>
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
