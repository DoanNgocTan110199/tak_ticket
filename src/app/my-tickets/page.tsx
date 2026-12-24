"use client";

import { money } from "@/components/app-shell";
import type { EmProduct } from "@/components/emerald";
import { api, Notice, QrImage } from "@/components/ui";
import Link from "next/link";
import { useEffect, useState } from "react";

type MyTicket = {
  ticketCode: string;
  status: string;
  validFrom: string;
  validTo: string;
  maxUses: number;
  usedCount: number;
  product?: { name: string; kind?: string } | null;
};

const STATUS: Record<string, string> = {
  issued: "Sẵn sàng vào cổng",
  partial: "Đã dùng một phần",
  used: "Đã dùng hết lượt",
  cancelled: "Đã hủy",
  expired: "Hết hạn",
  exchanged: "Đã đổi vé",
};

function fmtDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
}

export default function MyTicketsPage() {
  const [me, setMe] = useState<{ username: string; role: string } | null>(null);
  const [tickets, setTickets] = useState<MyTicket[]>([]);
  const [combo, setCombo] = useState<EmProduct | null>(null);
  const [qr, setQr] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ user?: { username: string; role: string } }>("/api/auth/me").then((d) => setMe(d.user || null));
    api<{ items: EmProduct[] }>("/api/shop/products").then((d) => {
      setCombo((d.items || []).find((p) => p.kind === "combo") || null);
    });
    api<{ items: MyTicket[] }>("/api/tickets").then(async (d) => {
      if (!d.ok) {
        setError(d.error || "Cần đăng nhập để xem vé của bạn");
        setLoaded(true);
        return;
      }
      const list = d.items || [];
      setTickets(list);
      setLoaded(true);
      const first = list.find((t) => t.status === "issued" || t.status === "partial");
      if (first) {
        const q = await api<{ qr: string }>(`/api/tickets/${first.ticketCode}/qr`);
        if (q.qr) setQr({ [first.ticketCode]: q.qr });
      }
    });
  }, []);

  async function showQr(code: string) {
    if (qr[code]) return;
    const q = await api<{ qr: string }>(`/api/tickets/${code}/qr`);
    if (q.qr) setQr((s) => ({ ...s, [code]: q.qr }));
  }

  const active = tickets.filter((t) => t.status === "issued" || t.status === "partial");
  const rest = tickets.filter((t) => !(t.status === "issued" || t.status === "partial"));

  return (
    <div className="em">
      <header className="em-top">
        <Link href="/shop" className="em-logo">TAK<span>Ticket</span></Link>
        <nav className="em-nav" aria-label="Điều hướng vé của tôi">
          <Link href="/shop">Mua vé</Link>
          <Link href="/my-tickets" aria-current="page">Vé của tôi</Link>
        </nav>
      </header>
      <main className="em-body" style={{ maxWidth: 640 }}>
        <div className="em-lab">Vé của tôi</div>
        <h1 className="em-sec" style={{ fontSize: 27 }}>
          {me ? `Xin chào, ${me.username}` : "Vé điện tử của bạn"}
        </h1>

        {error ? (
          <div style={{ marginTop: 14 }}>
            <Notice kind="error">{error}</Notice>
            <div style={{ marginTop: 12 }}>
              <Link href="/shop" className="em-btn em-pri">Đăng ký / mua vé</Link>{" "}
              <Link href="/login" className="em-btn em-ghost">Đăng nhập</Link>
            </div>
          </div>
        ) : null}

        {active.map((t) => (
          <section
            key={t.ticketCode}
            className="em-card"
            aria-label={`Vé ${t.product?.name || t.ticketCode}`}
            style={{ background: "linear-gradient(135deg,#0b5c43,#0e7c5b 60%,#35b58a)", color: "#fff" }}
          >
            <span className="em-chip">{STATUS[t.status] || t.status}</span>
            <h2 className="em-sec" style={{ color: "#fff", overflowWrap: "anywhere" }}>{t.product?.name || "Vé vào cổng"}</h2>
            <p className="em-sub" style={{ opacity: 0.92 }}>
              Mã vé <b>{t.ticketCode}</b> · còn {Math.max(0, t.maxUses - t.usedCount)}/{t.maxUses} lượt
              <br />Hiệu lực {fmtDate(t.validFrom)} – {fmtDate(t.validTo)}
            </p>
            {qr[t.ticketCode] ? (
              <div style={{ textAlign: "center", marginTop: 10 }}>
                <QrImage src={qr[t.ticketCode]} size={208} label={`Mã QR vé ${t.ticketCode}`} />
                <div className="em-muted" style={{ color: "#fff" }}>Đưa mã này tại cổng soát vé</div>
              </div>
            ) : (
              <button type="button" className="em-btn em-acc" style={{ marginTop: 12 }} onClick={() => void showQr(t.ticketCode)}>
                Hiện mã QR vào cổng
              </button>
            )}
          </section>
        ))}

        <nav className="em-qa" aria-label="Lối tắt nhanh">
          <Link href="/shop">Mua thêm vé</Link>
          <Link href="/shop#gia-ve">Xem giá vé</Link>
          <Link href="/shop#hoi-dap">Hỏi đáp</Link>
          <Link href="/login">Tài khoản</Link>
        </nav>

        {combo ? (
          <section className="em-card" aria-label="Combo đang bán" style={{ background: "linear-gradient(120deg,#f59e0b,#e4572e)", color: "#fff" }}>
            <h2 style={{ fontWeight: 900, overflowWrap: "anywhere" }}>{combo.name}</h2>
            <p className="em-sub" style={{ opacity: 0.95 }}>Đang bán với giá {money(combo.price)} — mua online, nhận vé QR ngay.</p>
            <Link href="/shop#gia-ve" className="em-btn" style={{ background: "#fff", color: "#9a3b12", marginTop: 10 }}>
              Xem combo
            </Link>
          </section>
        ) : null}

        {loaded && !error && tickets.length === 0 ? (
          <div className="em-empty">
            <b>Bạn chưa có vé nào</b>
            <p className="em-muted">Mua vé online để nhận vé điện tử QR vào cổng.</p>
            <Link href="/shop" className="em-btn em-pri" style={{ marginTop: 10 }}>Mua vé ngay</Link>
          </div>
        ) : null}
        {!loaded ? <div className="em-empty">Đang tải vé của bạn…</div> : null}

        {rest.length ? (
          <section aria-label="Vé đã dùng hoặc hết hạn" style={{ marginTop: 18 }}>
            <h2 className="em-sec" style={{ fontSize: 19 }}>Vé trước đây</h2>
            {rest.map((t) => (
              <article key={t.ticketCode} className="em-card em-ticket">
                <div style={{ minWidth: 0 }}>
                  <b style={{ overflowWrap: "anywhere" }}>{t.product?.name || "Vé vào cổng"}</b>
                  <div className="em-muted">{t.ticketCode} · đến {fmtDate(t.validTo)}</div>
                </div>
                <span className="em-chip em-chip-soft">{STATUS[t.status] || t.status}</span>
              </article>
            ))}
          </section>
        ) : null}

        <p className="em-muted" style={{ textAlign: "center", marginTop: 18 }}>
          Thêm trang này vào màn hình chính để mở như ứng dụng.
          Tính năng cài đặt và mở vé khi mạng yếu cần HTTPS (hoặc localhost).
        </p>
      </main>
    </div>
  );
}
