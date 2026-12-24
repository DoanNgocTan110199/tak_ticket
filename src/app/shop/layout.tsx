import type { Metadata } from "next";
import { prisma } from "@/lib/db";

// JSON-LD lấy giá thật từ DB nên trang bán vé render động, không prerender lúc build.
export const dynamic = "force-dynamic";

const appName = process.env.NEXT_PUBLIC_APP_NAME || "TAK Ticket";
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "";

export const metadata: Metadata = {
  title: "Đặt vé online",
  description:
    "Đặt vé online, thanh toán VietQR và nhận vé điện tử có mã QR vào cổng. Xem giá vé, combo gia đình và mua vé ngay trên điện thoại.",
  alternates: { canonical: "/shop" },
  openGraph: {
    title: `Đặt vé online | ${appName}`,
    description: "Chọn vé, thanh toán VietQR, nhận vé điện tử QR vào cổng — không xếp hàng tại quầy.",
    type: "website",
    locale: "vi_VN",
    url: "/shop",
  },
  twitter: {
    card: "summary",
    title: "Đặt vé online",
    description: "Chọn vé, thanh toán VietQR, nhận vé điện tử QR vào cổng.",
  },
};

/** JSON-LD chỉ dùng dữ liệu thật: sản phẩm đang bán + giá trong DB. DB lỗi thì bỏ qua, không bịa. */
async function jsonLd() {
  try {
    const [products, site] = await Promise.all([
      prisma.ticketProduct.findMany({
        where: { active: true },
        select: { name: true, price: true, kind: true },
        orderBy: { name: "asc" },
        take: 50,
      }),
      prisma.site.findFirst({ select: { name: true } }),
    ]);
    if (!products.length) return null;
    const offers = products.map((p) => ({
      "@type": "Offer",
      name: p.name,
      price: p.price,
      priceCurrency: "VND",
      availability: "https://schema.org/InStock",
      ...(siteUrl ? { url: `${siteUrl.replace(/\/$/, "")}/shop` } : {}),
    }));
    return [
      {
        "@context": "https://schema.org",
        "@type": "Event",
        name: site?.name ? `Vé vào cổng ${site.name}` : "Vé vào cổng",
        eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
        ...(site?.name ? { location: { "@type": "Place", name: site.name } } : {}),
        offers,
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: [
          {
            "@type": "Question",
            name: "Mua vé online xong vào cổng thế nào?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Thanh toán VietQR thành công, hệ thống phát hành vé điện tử có mã QR. Đưa mã QR tại cổng soát vé, không cần in giấy.",
            },
          },
          {
            "@type": "Question",
            name: "Vé có gửi về email không?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Có, vé được gửi qua email đã đăng ký và xem lại được ở mục Vé của tôi trên điện thoại.",
            },
          },
        ],
      },
    ];
  } catch {
    return null;
  }
}

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const data = await jsonLd();
  return (
    <>
      {data ? (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />
      ) : null}
      {children}
    </>
  );
}
