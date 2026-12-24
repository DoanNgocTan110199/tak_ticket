"use client";

import { AppShell, money } from "@/components/app-shell";
import { EmeraldScene, kindLabel, QtyControl, type EmProduct } from "@/components/emerald";
import { PaymentQr, type PaidTicket, type QrInfo } from "@/components/payment-qr";
import { api, Notice, QrImage } from "@/components/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Step = "attract" | "choose" | "pay" | "done";

export default function KioskPage() {
  const [products, setProducts] = useState<EmProduct[]>([]);
  const [step, setStep] = useState<Step>("attract");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [tickets, setTickets] = useState<PaidTicket[]>([]);
  const [pending, setPending] = useState<{ orderId: string; qr: QrInfo } | null>(null);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    api<{ items: EmProduct[] }>("/api/products").then((d) => setProducts(d.items || []));
  }, []);

  const reset = useCallback(() => {
    setStep("attract");
    setQty({});
    setQr(null);
    setTickets([]);
    setPending(null);
    setMsg(null);
    setBusy(false);
  }, []);

  // Tự về màn chờ: không để thông tin/mã vé của khách trước trên màn hình.
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (step === "done") timer.current = setTimeout(reset, 20_000);
    else if (step === "choose") timer.current = setTimeout(reset, 90_000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [step, qty, reset]);

  const lines = useMemo(
    () => products.filter((p) => (qty[p.id] || 0) > 0).map((p) => ({ p, n: qty[p.id] })),
    [products, qty],
  );
  const total = lines.reduce((s, l) => s + l.p.price * l.n, 0);
  const combo = products.find((p) => p.kind === "combo");
  const minPrice = products.length ? Math.min(...products.map((p) => p.price)) : null;

  async function showTicket(list: PaidTicket[]) {
    setPending(null);
    setTickets(list);
    setStep("done");
    const t = list[0];
    if (!t) return;
    const q = await api<{ qr: string }>(`/api/tickets/${t.ticketCode}/qr`);
    setQr(q.qr ?? null);
  }

  async function buy() {
    if (!lines.length) return;
    setBusy(true);
    setMsg(null);
    try {
      const created = await api<{ order: { id: string } }>("/api/orders", {
        body: {
          channel: "kiosk",
          useDate: new Date().toISOString().slice(0, 10),
          items: lines.map((l) => ({ productId: l.p.id, qty: l.n })),
        },
      });
      if (!created.ok) {
        setMsg({ kind: "error", text: created.error || "Không tạo được đơn, mời liên hệ nhân viên hỗ trợ" });
        return;
      }
      const paid = await api<{ pending?: boolean; qr?: QrInfo | null; order: { tickets?: PaidTicket[] } }>(
        `/api/orders/${created.order.id}/pay`,
        { body: { method: "vietqr" } },
      );
      if (!paid.ok) {
        setMsg({ kind: "error", text: paid.error || "Thanh toán thất bại, mời thử lại hoặc liên hệ nhân viên" });
        return;
      }
      if (paid.pending && paid.qr) {
        setPending({ orderId: created.order.id, qr: paid.qr });
        setStep("pay");
      } else {
        await showTicket(paid.order.tickets || []);
      }
    } finally {
      setBusy(false);
    }
  }

  async function closePending() {
    if (!pending) return;
    await api(`/api/orders/${pending.orderId}/cancel`, { body: { reason: "Khách huỷ tại kiosk", onlyUnpaid: true } });
    reset();
  }

  return (
    <AppShell>
      <div className="em em-kiosk" style={{ minHeight: "auto", borderRadius: 20, overflow: "hidden" }}>
        {step === "attract" ? (
          <>
            <section className="em-hero">
              <div>
                <span className="em-chip">Không cần xếp hàng tại quầy</span>
                <h1>Chạm để mua vé</h1>
                <p className="em-sub" style={{ margin: "0 auto", fontSize: 16 }}>
                  {combo ? `${combo.name} ${money(combo.price)} · ` : minPrice !== null ? `Vé từ ${money(minPrice)} · ` : ""}
                  thanh toán QR ngân hàng · nhận vé ngay tại máy
                </p>
                <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap", marginTop: 22, position: "relative", zIndex: 1 }}>
                  <button type="button" className="em-btn em-acc" style={{ padding: "24px 48px", fontSize: 21, borderRadius: 19 }} onClick={() => setStep("choose")}>
                    Mua vé
                  </button>
                  <button
                    type="button"
                    className="em-btn"
                    style={{ background: "rgba(255,255,255,.18)", color: "#fff", padding: "24px 38px", fontSize: 18, borderRadius: 19 }}
                    onClick={() => setStep("choose")}
                  >
                    Xem giá vé
                  </button>
                </div>
                <div className="em-stats" style={{ textAlign: "left" }}>
                  <div className="em-stat"><b>1 phút</b><span>từ chạm tới cầm vé</span></div>
                  <div className="em-stat"><b>VietQR</b><span>mọi ngân hàng</span></div>
                  <div className="em-stat"><b>{combo ? money(combo.price) : minPrice !== null ? money(minPrice) : "—"}</b><span>{combo ? combo.name : "giá vé từ"}</span></div>
                  <div className="em-stat"><b>QR</b><span>vào cổng không cần in</span></div>
                </div>
              </div>
              <EmeraldScene />
            </section>
            <div className="em-marquee">Thanh toán QR ngân hàng · Vé điện tử vào cổng ngay · Cần hỗ trợ mời liên hệ nhân viên gần nhất</div>
          </>
        ) : null}

        {step === "choose" ? (
          <main className="em-body" style={{ width: "100%" }}>
            <div className="em-lab">Kiosk · Chọn vé</div>
            <h1 className="em-sec" style={{ fontSize: 30 }}>Bạn đi mấy người?</h1>
            {msg ? <div style={{ marginTop: 12 }}><Notice kind={msg.kind}>{msg.text}</Notice></div> : null}
            {products.map((p) => (
              <article key={p.id} className={`em-card em-ticket ${p.kind === "combo" ? "em-hot" : ""}`} aria-label={p.name}>
                {p.kind === "combo" ? <span className="em-badge">Combo tiết kiệm</span> : null}
                <div style={{ minWidth: 0 }}>
                  <h2 style={{ fontSize: 19, fontWeight: 900, overflowWrap: "anywhere" }}>{p.name}</h2>
                  <div className="em-muted">{kindLabel(p)}</div>
                  <div className="em-price" style={{ marginTop: 4 }}>{money(p.price)}</div>
                </div>
                <QtyControl label={p.name} value={qty[p.id] || 0} onChange={(v) => setQty({ ...qty, [p.id]: v })} />
              </article>
            ))}
            {products.length === 0 ? (
              <div className="em-empty"><b>Chưa có loại vé nào đang bán</b><p className="em-muted">Mời liên hệ nhân viên hỗ trợ.</p></div>
            ) : null}
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginTop: 18 }}>
              <button type="button" className="em-btn em-ghost" style={{ padding: "17px 24px" }} onClick={reset}>
                Quay lại
              </button>
              <button
                type="button"
                className="em-btn em-pri"
                style={{ padding: "17px 30px", fontSize: 17 }}
                disabled={!lines.length || busy}
                onClick={() => void buy()}
              >
                {busy ? "Đang tạo mã thanh toán…" : `Thanh toán ${money(total)}`}
              </button>
            </div>
            <p className="em-muted" style={{ textAlign: "center", marginTop: 12 }}>Màn hình tự về trang đầu nếu không thao tác.</p>
          </main>
        ) : null}

        {step === "pay" && pending ? (
          <main className="em-body" style={{ width: "100%" }}>
            <div className="em-lab">Kiosk · Thanh toán</div>
            <h1 className="em-sec" style={{ fontSize: 28 }}>Quét QR bằng ứng dụng ngân hàng</h1>
            <div style={{ marginTop: 14 }}>
              <PaymentQr key={pending.qr.paymentId} qr={pending.qr} onPaid={(t) => void showTicket(t)} onClose={() => void closePending()} />
            </div>
          </main>
        ) : null}

        {step === "done" ? (
          <main className="em-body" style={{ width: "100%", textAlign: "center" }}>
            <div className="em-lab">Kiosk · Nhận vé</div>
            <h1 className="em-sec" style={{ fontSize: 30 }}>Vé của bạn đã sẵn sàng</h1>
            <section className="em-card" style={{ maxWidth: 440, margin: "14px auto" }} aria-label="Vé đã phát hành">
              {tickets.map((t) => (
                <div key={t.ticketCode} style={{ fontWeight: 900, fontSize: 18 }}>{t.ticketCode}</div>
              ))}
              {qr ? <div style={{ marginTop: 10 }}><QrImage src={qr} size={224} label="Mã QR vé" /></div> : null}
              <p className="em-muted" style={{ marginTop: 10 }}>
                Đưa mã QR tại cổng soát vé. Chúc bạn một ngày xanh mát.
                Màn hình tự về trang đầu sau ít giây để bảo vệ thông tin của bạn.
              </p>
            </section>
            <button type="button" className="em-btn em-pri" style={{ padding: "17px 30px" }} onClick={reset}>
              Hoàn tất
            </button>
          </main>
        ) : null}
      </div>
    </AppShell>
  );
}
