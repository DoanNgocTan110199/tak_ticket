"use client";

import { AppShell, money } from "@/components/app-shell";
import { kindLabel, QtyControl, type EmProduct } from "@/components/emerald";
import { api, Button, Notice, QrImage, SelectField, StatusBadge, TextField } from "@/components/ui";
import { PaymentQr, type QrInfo } from "@/components/payment-qr";
import { Printer, Warning } from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Ticket = { ticketCode: string; status: string };
type CartLine = { productId: string; name: string; qty: number; price: number };
type RecentOrder = {
  code: string;
  status: string;
  total: number;
  createdAt: string;
  channel: string;
  items?: { qty: number; product?: { name: string } | null }[];
};

const CHANNEL: Record<string, string> = { pos: "Tại quầy", web: "Online", kiosk: "Kiosk", agent: "Đại lý" };

export default function PosPage() {
  const [products, setProducts] = useState<EmProduct[]>([]);
  const [recent, setRecent] = useState<RecentOrder[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [voucher, setVoucher] = useState("");
  const [useDate, setUseDate] = useState(new Date().toISOString().slice(0, 10));
  const [cashGiven, setCashGiven] = useState("");
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [issued, setIssued] = useState<Ticket[]>([]);
  const [qr, setQr] = useState<string | null>(null);
  const [method, setMethod] = useState("cash");
  const [busy, setBusy] = useState<"pay" | "fail" | null>(null);
  const [pending, setPending] = useState<{ orderId: string; qr: QrInfo } | null>(null);
  // RBAC-3: ca thu ngân
  type ShiftInfo = { id: string; openingCash: number; counter: { name: string }; site: { name: string } };
  const [shift, setShift] = useState<ShiftInfo | null>(null);
  const [counters, setCounters] = useState<{ id: string; name: string; site: { name: string } }[]>([]);
  const [counterId, setCounterId] = useState("");
  const [openingCash, setOpeningCash] = useState("");
  const [countedCash, setCountedCash] = useState("");
  const [shiftTotals, setShiftTotals] = useState<{ cashIn: number; qrTotal: number; orderCount: number } | null>(null);
  const loadShift = useCallback(() => {
    api<{ current: ShiftInfo | null; counters: typeof counters; totals: typeof shiftTotals }>("/api/shifts").then((d) => {
      if (!d.ok) return;
      setShift(d.current); setCounters(d.counters || []); setShiftTotals(d.totals);
      if (!counterId && d.counters?.[0]) setCounterId(d.counters[0].id);
    });
  }, [counterId]);
  async function openShift() {
    const res = await api("/api/shifts", { body: { counterId, openingCash: Number(openingCash.replace(/\D/g, "")) || 0 } });
    if (!res.ok) { setMsg({ kind: "error", text: res.error || "Không mở được ca" }); return; }
    setMsg({ kind: "success", text: "Đã mở ca — bắt đầu bán vé." }); loadShift();
  }
  async function closeShift() {
    if (!shift) return;
    const res = await api<{ shift: { expectedCash: number; cashDiff: number; qrTotal: number } }>(`/api/shifts/${shift.id}/close`, {
      body: { countedCash: Number(countedCash.replace(/\D/g, "")) || 0 },
    });
    if (!res.ok) { setMsg({ kind: "error", text: res.error || "Không đóng được ca" }); return; }
    setMsg({ kind: "success", text: `Đã đóng ca. Tiền mặt dự kiến ${money(res.shift.expectedCash)}, chênh lệch ${money(res.shift.cashDiff)}, QR ${money(res.shift.qrTotal)}.` });
    setCountedCash(""); loadShift();
  }

  const loadRecent = useCallback(() => {
    api<{ items: RecentOrder[] }>("/api/orders").then((d) => {
      if (d.ok) setRecent((d.items || []).slice(0, 5));
    });
  }, []);

  useEffect(() => {
    api<{ items: EmProduct[] }>("/api/products").then((d) => setProducts(d.items || []));
    loadRecent();
    loadShift();
  }, [loadRecent, loadShift]);

  function add(p: EmProduct) {
    setCart((c) => {
      const f = c.find((x) => x.productId === p.id);
      if (f) return c.map((x) => (x.productId === p.id ? { ...x, qty: x.qty + 1 } : x));
      return [...c, { productId: p.id, name: p.name, qty: 1, price: p.price }];
    });
  }

  function setLineQty(productId: string, qty: number) {
    setCart((c) => c.map((x) => (x.productId === productId ? { ...x, qty } : x)).filter((x) => x.qty > 0));
  }

  async function showIssued(tickets: Ticket[], orderCode: string) {
    setPending(null);
    setIssued(tickets);
    setCart([]);
    setMsg({ kind: "success", text: `Đã phát hành ${tickets.length} vé — đơn ${orderCode}. In vé và bill cho khách.` });
    loadRecent();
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
    loadRecent();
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
        loadRecent();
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
  const given = Number(cashGiven.replace(/[^\d]/g, "")) || 0;
  const change = given > 0 ? given - total : null;

  return (
    <AppShell>
      <div className="em" style={{ minHeight: "auto", borderRadius: 20, overflow: "hidden" }}>
        <div className="em-body" style={{ maxWidth: "none" }}>
          <div className="em-lab">POS · Bán vé tại quầy</div>
          <h1 className="em-sec" style={{ fontSize: 27 }}>Chạm loại vé, thu tiền, in vé</h1>

          {pending ? (
            <div style={{ marginTop: 14 }}>
              <PaymentQr key={pending.qr.paymentId} qr={pending.qr} allowManualConfirm onPaid={showIssued} onClose={closePending} />
            </div>
          ) : null}
          {msg ? <div style={{ marginTop: 14 }}><Notice kind={msg.kind}>{msg.text}</Notice></div> : null}
          <div className="em-card" style={{ marginTop: 14 }}>
            {shift ? (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <b>Ca đang mở: {shift.counter.name} · {shift.site.name}</b>
                  <div style={{ opacity: 0.75, fontSize: 13 }}>
                    Tiền đầu ca {money(shift.openingCash)}
                    {shiftTotals ? ` · ${shiftTotals.orderCount} đơn · tiền mặt ${money(shiftTotals.cashIn)} · QR ${money(shiftTotals.qrTotal)}` : ""}
                  </div>
                </div>
                <TextField label="Tiền mặt đếm được khi đóng ca" value={countedCash} onChange={(e) => setCountedCash(e.target.value)} />
                <Button onClick={closeShift}>Đóng ca, chốt tiền</Button>
              </div>
            ) : (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <b>Chưa mở ca</b>
                  <div style={{ opacity: 0.75, fontSize: 13 }}>Mở ca tại quầy trước khi bán vé để chốt tiền cuối ca.</div>
                </div>
                <SelectField label="Quầy" value={counterId} onChange={(e) => setCounterId(e.target.value)}>
                  {counters.map((c) => (<option key={c.id} value={c.id}>{c.name} · {c.site.name}</option>))}
                </SelectField>
                <TextField label="Tiền mặt đầu ca" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} />
                <Button onClick={openShift} disabled={!counterId}>Mở ca</Button>
              </div>
            )}
          </div>

          {issued.length > 0 ? (
            <section className="em-card" aria-label="Vé vừa phát hành">
              <h2 style={{ fontWeight: 900 }}>Vé vừa phát hành ({issued.length})</h2>
              <ul style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                {issued.map((t) => (
                  <li key={t.ticketCode} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <b>{t.ticketCode}</b>
                    <StatusBadge value={t.status} />
                  </li>
                ))}
              </ul>
              {qr ? <div style={{ marginTop: 10 }}><QrImage src={qr} size={192} label="Mã QR vé đầu tiên" /></div> : null}
              <button type="button" className="em-btn em-pri" style={{ marginTop: 12 }} onClick={() => window.print()}>
                <Printer size={17} aria-hidden="true" /> In vé + bill
              </button>
            </section>
          ) : null}

          <section aria-labelledby="pos-products" style={{ marginTop: 16 }}>
            <h2 id="pos-products" className="em-sec" style={{ fontSize: 20 }}>Loại vé đang bán</h2>
            <div className="em-posgrid">
              {products.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="em-posbtn"
                  style={p.kind === "combo" ? { background: "#f2c14e" } : undefined}
                  onClick={() => add(p)}
                  aria-label={`Thêm ${p.name}, ${money(p.price)}`}
                >
                  <b>{p.name}</b>
                  {money(p.price)}
                  <div className="em-muted">{kindLabel(p)} · chạm để thêm vào giỏ</div>
                </button>
              ))}
            </div>
            {products.length === 0 ? (
              <div className="em-empty"><b>Chưa có loại vé nào</b><p className="em-muted">Tạo sản phẩm vé ở mục Sản phẩm trước khi bán tại quầy.</p></div>
            ) : null}
          </section>

          <div className="em-grid" style={{ marginTop: 8 }}>
            <div>
              <section className="em-card" aria-labelledby="pos-cart">
                <h2 id="pos-cart" style={{ fontWeight: 900 }}>Giỏ vé của khách</h2>
                {cart.length === 0 ? <p className="em-muted" style={{ marginTop: 8 }}>Chưa có vé nào. Chạm loại vé phía trên để bắt đầu.</p> : null}
                {cart.map((c) => (
                  <div key={c.productId} className="em-ticket" style={{ marginTop: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <b style={{ overflowWrap: "anywhere" }}>{c.name}</b>
                      <div className="em-muted">{money(c.price)} × {c.qty} = {money(c.price * c.qty)}</div>
                    </div>
                    <QtyControl label={c.name} value={c.qty} onChange={(v) => setLineQty(c.productId, v)} />
                  </div>
                ))}
              </section>

              {recent.length ? (
                <section className="em-card" aria-label="Đơn gần đây">
                  <div className="em-lab">Đơn gần đây</div>
                  <div className="em-tl">
                    {recent.map((o) => (
                      <div key={o.code}>
                        <b>{new Date(o.createdAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</b>
                        <span style={{ overflowWrap: "anywhere" }}>
                          {(o.items || []).map((i) => `${i.product?.name || "Vé"} × ${i.qty}`).join(", ") || o.code}
                          {" · "}{CHANNEL[o.channel] || o.channel} · {money(o.total)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>

            <section className="em-card" aria-label="Thu tiền">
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
                {method === "cash" ? (
                  <TextField
                    label="Khách đưa (đ)"
                    inputMode="numeric"
                    placeholder="VD: 400000"
                    value={cashGiven}
                    onChange={(e) => setCashGiven(e.target.value)}
                  />
                ) : null}
              </div>

              <div className="em-perf" />
              <div className="em-muted">Tổng thu</div>
              <div style={{ fontSize: 32, fontWeight: 900 }}>{money(total)}</div>
              {change !== null ? (
                <p style={{ fontWeight: 800, color: change >= 0 ? "#0b5c43" : "#b91c1c" }}>
                  {change >= 0 ? `Tiền thừa trả khách: ${money(change)}` : `Khách còn thiếu: ${money(-change)}`}
                </p>
              ) : null}

              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
                <Button
                  variant="primary"
                  size="lg"
                  className="flex-1"
                  disabled={!cart.length || busy !== null || !!pending}
                  loading={busy === "pay"}
                  onClick={() => checkout(false)}
                >
                  {method === "vietqr" ? "Tạo mã chuyển khoản" : method === "cash" ? "Thu tiền mặt & in vé" : "Thanh toán & phát hành"}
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
              <p className="em-muted" style={{ marginTop: 12 }}>
                Hoàn/hủy vé xử lý ở <Link href="/orders">Đơn hàng</Link>. Duyệt hoàn 2 bước là giai đoạn sau, chưa áp dụng tại màn này.
              </p>
            </section>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
