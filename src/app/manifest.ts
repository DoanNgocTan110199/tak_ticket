import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: process.env.NEXT_PUBLIC_APP_NAME || "TAK Ticket",
    short_name: "TAK Ticket",
    description: "Đặt vé, xem vé điện tử và vào cổng bằng mã QR.",
    start_url: "/my-tickets",
    scope: "/",
    display: "standalone",
    background_color: "#eff6f0",
    theme_color: "#0e7c5b",
    lang: "vi",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
