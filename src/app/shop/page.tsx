"use client";

import { money } from "@/components/app-shell";
import { PaymentQr, type PaidTicket, type QrInfo } from "@/components/payment-qr";
import { api, Button, Notice, QrImage, TextField } from "@/components/ui";
import { Storefront, UserPlus } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";

type Product = { id: string; name: string; price: number; code: string };

export default function ShopPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [me, setMe] = useState<{ username: string; role: string } | null>(null);
  const [form, setForm] = useState({ name: "", username: "", password: "123456", phone: "" });
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);
  const [pending, setPending] = useState<QrInfo | null>(null);

  useEffect(() => {
    api<{ items: Product[] }>("/api/shop/products").then((d) => setProducts(d.items || []));
    api<{ user?: { username: string; role: string } }>("/api/auth/me").then((d) => setMe(d.user || null));
  }, []);

  async function buy(p: Product) {
    setMsg(null);
    setQr(null);
    setBusyId(p.id);
    try {
      const created = await api<{ order: { id: string } }>("/api/orders", {
        body: {
          channel: "web",
          useDate: new Date().toISOString().slice(0, 10),
          items: [{ productId: p.id, qty: 1 }],
        },
      });
      if (!created.ok) {
        setMsg({ kind: "error", text: created.error || "Cần đăng nhập / đăng ký" });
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
      if (paid.pending && paid.qr) setPending(paid.qr);
      else await showTicket(paid.order.tickets || []);
    } finally {
      setBusyId(null);
    }
  }

  async function showTicket(tickets: PaidTicket[]) {
    setPending(null);
    const t = tickets[0];
    if (!t) return;
    const q = await api<{ qr: string }>(`/api/tickets/${t.ticketCode}/qr`);
    setQr(q.qr ?? null);
    setMsg({ kind: "success", text: `Thanh toán thành công — vé ${t.ticketCode}. Vé cũng được gửi qua email/SMS.` });
  }

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-6">
      <header className="flex flex-wrap items-center justify-between gap-2 mb-6">
        <h1 className="flex items-center gap-2">
          <Storefront size={26} aria-hidden="true" />
          Đặt vé online
        </h1>
        <Link href="/login" className="btn btn-sm">
          Nhân viên đăng nhập
        </Link>
      </header>
      <main>
        {!me ? (
          <form
            className="card grid md:grid-cols-4 gap-3 mb-6 items-end"
            aria-label="Đăng ký khách hàng"
            onSubmit={async (e) => {
              e.preventDefault();
              setRegistering(true);
              const res = await api<{ user: { username: string; role: string } }>("/api/shop/register", { body: form });
              setRegistering(false);
              if (!res.ok) {
                setMsg({ kind: "error", text: res.error || "Đăng ký thất bại" });
                return;
              }
              setMe(res.user);
              setMsg(null);
            }}
          >
            <TextField label="Họ tên" autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <TextField label="Tài khoản" autoComplete="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
            <TextField label="Số điện thoại" type="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <Button type="submit" variant="primary" loading={registering} icon={<UserPlus size={18} aria-hidden="true" />}>
              Đăng ký & vào
            </Button>
          </form>
        ) : (
          <p className="muted mb-4">Xin chào, {me.username}</p>
        )}
        {pending ? (
          <div className="mb-4">
            <PaymentQr
              key={pending.paymentId}
              qr={pending}
              onPaid={(t) => void showTicket(t)}
              onClose={() => setPending(null)}
            />
          </div>
        ) : null}
        <div className="flex flex-col gap-3 items-start mb-4">
          {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
          {qr ? <QrImage src={qr} size={192} /> : null}
        </div>
        <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
          {products.map((p) => (
            <section key={p.id} className="card" aria-label={p.name}>
              <h2>{p.name}</h2>
              <div className="muted mb-3">{money(p.price)}</div>
              <Button variant="primary" className="btn-block" loading={busyId === p.id} disabled={busyId !== null || !!pending} onClick={() => buy(p)}>
                Mua vé
              </Button>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
