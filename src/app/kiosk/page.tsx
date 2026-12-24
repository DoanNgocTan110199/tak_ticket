"use client";

import { AppShell, money } from "@/components/app-shell";
import { PaymentQr, type PaidTicket, type QrInfo } from "@/components/payment-qr";
import { api, Notice, PageHeader, QrImage } from "@/components/ui";
import { Desktop } from "@phosphor-icons/react";
import { useEffect, useState } from "react";

type Product = { id: string; name: string; price: number; code: string };

export default function KioskPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [pending, setPending] = useState<{ orderId: string; qr: QrInfo } | null>(null);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    api<{ items: Product[] }>("/api/products").then((d) => setProducts(d.items || []));
  }, []);

  async function showTicket(tickets: PaidTicket[]) {
    setPending(null);
    const t = tickets[0];
    if (!t) return;
    const q = await api<{ qr: string }>(`/api/tickets/${t.ticketCode}/qr`);
    setQr(q.qr ?? null);
    setMsg({ kind: "success", text: `Vé ${t.ticketCode} đã phát hành. Quét mã QR tại cổng.` });
  }

  async function buy(p: Product) {
    setBusyId(p.id);
    setMsg(null);
    setQr(null);
    try {
      const created = await api<{ order: { id: string } }>("/api/orders", {
        body: {
          channel: "kiosk",
          useDate: new Date().toISOString().slice(0, 10),
          items: [{ productId: p.id, qty: 1 }],
        },
      });
      if (!created.ok) {
        setMsg({ kind: "error", text: created.error || "Không tạo được đơn" });
        return;
      }
      const paid = await api<{ pending?: boolean; qr?: QrInfo | null; order: { tickets?: PaidTicket[] } }>(
        `/api/orders/${created.order.id}/pay`,
        { body: { method: "vietqr" } },
      );
      if (!paid.ok) {
        setMsg({ kind: "error", text: paid.error || "Thanh toán thất bại" });
        return;
      }
      if (paid.pending && paid.qr) setPending({ orderId: created.order.id, qr: paid.qr });
      else await showTicket(paid.order.tickets || []);
    } finally {
      setBusyId(null);
    }
  }

  async function closePending() {
    if (!pending) return;
    await api(`/api/orders/${pending.orderId}/cancel`, { body: { reason: "Khách huỷ tại kiosk", onlyUnpaid: true } });
    setPending(null);
  }

  return (
    <AppShell>
      <PageHeader title="Kiosk tự phục vụ" icon={<Desktop size={26} aria-hidden="true" />} subtitle="Chọn loại vé, quét VietQR bằng app ngân hàng và nhận mã vào cổng" />
      {pending ? (
        <PaymentQr key={pending.qr.paymentId} qr={pending.qr} onPaid={(t) => void showTicket(t)} onClose={closePending} />
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {products.map((p) => (
            <button
              key={p.id}
              type="button"
              className="card text-left cursor-pointer"
              style={{ minHeight: 96 }}
              disabled={busyId !== null}
              aria-busy={busyId === p.id || undefined}
              onClick={() => buy(p)}
            >
              <div className="text-lg font-semibold">{p.name}</div>
              <div className="muted">{money(p.price)}</div>
              <div className="hint">{busyId === p.id ? "Đang tạo mã thanh toán…" : "Chạm để mua"}</div>
            </button>
          ))}
        </div>
      )}
      <div className="mt-4 flex flex-col gap-3 items-start">
        {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
        {qr ? <QrImage src={qr} size={224} /> : null}
      </div>
    </AppShell>
  );
}
