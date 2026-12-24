import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "";
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/shop"],
        disallow: ["/api/", "/pos", "/kiosk", "/my-tickets", "/login", "/orders", "/tickets", "/reports", "/settings", "/app-settings", "/gate", "/devices", "/integrations", "/agents", "/customers", "/products"],
      },
    ],
    ...(siteUrl ? { sitemap: `${siteUrl.replace(/\/$/, "")}/sitemap.xml` } : {}),
  };
}
