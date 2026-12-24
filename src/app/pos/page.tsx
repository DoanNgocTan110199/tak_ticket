"use client";

import { AppShell, money } from "@/components/app-shell";
import { api, Button, Notice, PageHeader, QrImage, SelectField, StatusBadge, TextField } from "@/components/ui";
import { PaymentQr, type QrInfo } from "@/components/payment-qr";
import { CashRegister, Minus, Plus, ShoppingCart, Warning } from "@phosphor-icons/react";
import { useEffect, useState } from "react";

type Product = { id: string; name: string; code: string; price: number; kind: string };
type Ticket = { ticketCode: string; status: string };
type CartLine = { productId: string; name: string; qty: number; price: number };

export default function PosPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [voucher, setVoucher] = useState("");
  const [useDate, setUseDate] = useState(new Date().toISOString().slice(0, 10));
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [issued, setIssued] = useState<Ticket[]>([]);
  const [qr, setQr] = useState<string | null>(null);
  const [method, setMethod] = useState("cash");
  const [busy, setBusy] = useState<"pay" | "fail" | null>(null);
  const [pending, setPending] = useState<{ orderId: string; qr: QrInfo } | null>(null);

  useEffect(() => {
    api<{ items: Product[] }>("/api/products").then((d) => setProducts(d.items || []));
  }, []);

  function add(p: Product) {
    setCart((c) => {
      const f = c.find((x) => x.productId === p.id);
      if (f) return c.map((x) => (x.productId === p.id ? { ...x, qty: x.qty + 1 } : x));
      return [...c, { productId: p.id, name: p.name, qty: 1, price: p.price }];
    });
  }

  function change(productId: string, delta: number) {
    setCart((c) =>
      c.map((x) => (x.productId === productId ? { ...x, qty: x.qty + delta } : x)).filter((x) => x.qty > 0),
    );
  }

  async function showIssued(tickets: Ticket[], orderCode: string) {
    setPending(null);
    setIssued(tickets);
    setCart([]);
    setMsg({ kind: "success", text: `Đã phát hành ${tickets.length} vé — đơn ${orderCode}` });
    if (tickets[0]) {
      const q = await api<{ qr: string }>(`/api/tickets/${tickets[0].ticketCode}/qr`);
      setQr(q.qr ?? null);
    }
  }

  async function closePending() {
    if (!pending) return;
    const res = await api(`/api/orders/${pending.orderId}/cancel`, {
      body: { reason: "Đóng màn hình chờ chuyển khoản", onlyUnpaid: true },
    });
    if (!res.ok) {
      setMsg({ kind: "error", text: res.error || "Không huỷ được đơn" });
      return;
    }
    setPending(null);
    setMsg({ kind: "error", text: `Đã huỷ đơn ${pending.qr.orderCode} — chọn lại phương thức thanh toán` });
  }

  async function checkout(failPay = false) {
    setMsg(null);
    setIssued([]);
    setQr(null);
    setBusy(failPay ? "fail" : "pay");
    try {
      const created = await api<{ order: { id: string } }>("/api/orders", {
        body: {
          channel: "pos",
          useDate,
          voucherCode: voucher || undefined,
          items: cart.map((c) => ({ productId: c.productId, qty: c.qty })),
        },
      });
      if (!created.ok) {
        setMsg({ kind: "error", text: created.error || "Không tạo được đơn" });
        return;
      }
      const paid = await api<{ pending?: boolean; qr?: QrInfo | null; order: { id: string; code: string; tickets?: Ticket[] } }>(
        `/api/orders/${created.order.id}/pay`,
        { body: { method, simulateFail: failPay } },
      );
      if (!paid.ok) {
        setMsg({ kind: "error", text: paid.error || "Thanh toán thất bại — chưa phát hành vé" });
        return;
      }
      if (paid.pending && paid.qr) {
        setPending({ orderId: created.order.id, qr: paid.qr });
        return;
      }
      await showIssued(paid.order?.tickets || [], paid.order.code);
    } finally {
      setBusy(null);
    }
  }

  const total = cart.reduce((s, c) => s + c.price * c.qty, 0);

  return (
    <AppShell>
      <PageHeader title="Bán vé POS" icon={<CashRegister size={26} aria-hidden="true" />} subtitle="Chọn sản phẩm, thu tiền và phát hành vé tại quầy" />
      {pending ? (
        <div className="mb-4">
          <PaymentQr key={pending.qr.paymentId} qr={pending.qr} allowManualConfirm onPaid={showIssued} onClose={closePending} />
        </div>
      ) : null}
      <div className="grid lg:grid-cols-2 gap-4">
        <section className="card" aria-labelledby="pos-products">
          <h2 id="pos-products" className="card-title">
            Sản phẩm
          </h2>
          <div className="flex flex-col gap-2">
            {products.map((p) => (
              <button
                key={p.id}
                type="button"
                className="btn btn-lg text-left"
                style={{ justifyContent: "space-between" }}
                onClick={() => add(p)}
                aria-label={`Thêm ${p.name}, ${money(p.price)}`}
              >
                <span className="flex items-center gap-2">
                  <Plus size={18} aria-hidden="true" />
                  <span>
                    {p.name} <span className="muted mono">{p.code}</span>
                  </span>
                </span>
                <span className="font-semibold">{money(p.price)}</span>
              </button>
            ))}
            {products.length === 0 ? <div className="empty">Chưa có sản phẩm</div> : null}
          </div>
        </section>

        <section className="card" aria-labelledby="pos-cart">
          <h2 id="pos-cart" className="card-title">
            <ShoppingCart size={18} aria-hidden="true" />
            Đơn hiện tại
          </h2>
          {cart.length === 0 ? <p className="muted mb-3">Chưa có sản phẩm nào trong đơn.</p> : null}
          <ul className="flex flex-col gap-2 mb-3">
            {cart.map((c) => (
              <li key={c.productId} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">{c.name}</span>
                <span className="flex items-center gap-1">
                  <button type="button" className="btn btn-sm" aria-label={`Giảm số lượng ${c.name}`} onClick={() => change(c.productId, -1)}>
                    <Minus size={14} aria-hidden="true" />
                  </button>
                  <span className="w-8 text-center font-semibold" aria-live="polite">
                    {c.qty}
                  </span>
                  <button type="button" className="btn btn-sm" aria-label={`Tăng số lượng ${c.name}`} onClick={() => change(c.productId, 1)}>
                    <Plus size={14} aria-hidden="true" />
                  </button>
                </span>
                <span className="w-28 text-right font-medium">{money(c.price * c.qty)}</span>
              </li>
            ))}
          </ul>

          <div className="grid sm:grid-cols-2 gap-3">
            <TextField label="Ngày sử dụng" type="date" value={useDate} onChange={(e) => setUseDate(e.target.value)} />
            <TextField label="Mã voucher" placeholder="VD: WELCOME10" value={voucher} onChange={(e) => setVoucher(e.target.value)} />
            <SelectField label="Phương thức thanh toán" className="sm:col-span-2" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="cash">Tiền mặt</option>
              <option value="vietqr">Chuyển khoản VietQR (tự xác nhận)</option>
              <option value="pos">Máy POS / thẻ</option>
              <option value="agent_credit">Công nợ đại lý</option>
              <option value="simulated">Cổng giả lập (demo)</option>
            </SelectField>
          </div>

          <div className="flex items-baseline justify-between mt-4 mb-3">
            <span className="muted">Tạm tính</span>
            <span className="text-2xl font-bold">{money(total)}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              size="lg"
              className="flex-1"
              disabled={!cart.length || busy !== null || !!pending}
              loading={busy === "pay"}
              onClick={() => checkout(false)}
            >
              {method === "vietqr" ? "Tạo mã chuyển khoản" : "Thanh toán & phát hành"}
            </Button>
            <Button
              variant="danger"
              size="lg"
              disabled={!cart.length || busy !== null || !!pending}
              loading={busy === "fail"}
              icon={<Warning size={18} aria-hidden="true" />}
              onClick={() => checkout(true)}
              title="Dùng để thử luồng thanh toán lỗi"
            >
              Giả lập lỗi TT
            </Button>
          </div>

          {msg ? (
            <div className="mt-3">
              <Notice kind={msg.kind}>{msg.text}</Notice>
            </div>
          ) : null}
          {issued.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-1">
              {issued.map((t) => (
                <li key={t.ticketCode} className="flex items-center gap-2">
                  <span className="mono font-semibold">{t.ticketCode}</span>
                  <StatusBadge value={t.status} />
                </li>
              ))}
            </ul>
          ) : null}
          {qr ? (
            <div className="mt-3">
              <QrImage src={qr} size={192} />
            </div>
          ) : null}
        </section>
      </div>
    </AppShell>
  );
}
