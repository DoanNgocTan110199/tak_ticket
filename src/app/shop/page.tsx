"use client";

import { money } from "@/components/app-shell";
import { EmeraldScene, kindLabel, QtyControl, type EmProduct } from "@/components/emerald";
import { PaymentQr, type PaidTicket, type QrInfo } from "@/components/payment-qr";
import { api, Button, Notice, QrImage, TextField } from "@/components/ui";
import { UserPlus } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

const EXPERIENCES = [
  { name: "Vòng quay & ngắm cảnh", desc: "Điểm ngắm toàn cảnh từ trên cao", bg: "linear-gradient(150deg,#f59e0b,#0e7c5b)" },
  { name: "Khu vui chơi gia đình", desc: "Không gian chơi cho trẻ em và cả nhà", bg: "linear-gradient(150deg,#0ea5c6,#0e7c5b)" },
  { name: "Thiên nhiên xanh", desc: "Đường dạo, vườn cây và góc nghỉ mát", bg: "linear-gradient(150deg,#65a30d,#0b5c43)" },
  { name: "Ẩm thực tại chỗ", desc: "Khu ăn uống phục vụ trong ngày", bg: "linear-gradient(150deg,#e4572e,#b45309)" },
  { name: "Sự kiện & biểu diễn", desc: "Chương trình theo lịch của điểm đến", bg: "linear-gradient(150deg,#26337a,#0ea5c6)" },
  { name: "Góc check-in", desc: "Điểm chụp ảnh lưu niệm cho gia đình", bg: "linear-gradient(150deg,#14532d,#35b58a)" },
];

const FAQ = [
  { q: "Mua vé online xong vào cổng thế nào?", a: "Thanh toán VietQR thành công, hệ thống phát hành vé điện tử có mã QR. Bạn đưa mã QR tại cổng soát vé, không cần in giấy." },
  { q: "Chuyển khoản xong chưa thấy vé thì sao?", a: "Trang thanh toán tự kiểm tra giao dịch vài giây một lần. Nếu ngân hàng báo chậm, hệ thống đối soát tự động và phát hành vé khi tiền về." },
  { q: "Vé có gửi về email không?", a: "Có, vé được gửi qua email đã đăng ký và xem lại được ở mục Vé của tôi trên điện thoại." },
  { q: "Muốn đổi hoặc hoàn vé thì liên hệ đâu?", a: "Liên hệ quầy hỗ trợ hoặc nhân viên tại điểm đến để được xử lý theo chính sách hiện hành." },
];

export default function ShopPage() {
  const [products, setProducts] = useState<EmProduct[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [me, setMe] = useState<{ username: string; role: string } | null>(null);
  const [form, setForm] = useState({ name: "", username: "", password: "123456", phone: "" });
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [tickets, setTickets] = useState<PaidTicket[]>([]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [pending, setPending] = useState<QrInfo | null>(null);

  useEffect(() => {
    api<{ items: EmProduct[] }>("/api/shop/products").then((d) => {
      setProducts(d.items || []);
      setLoaded(true);
    });
    api<{ user?: { username: string; role: string } }>("/api/auth/me").then((d) => setMe(d.user || null));
  }, []);

  const lines = useMemo(
    () => products.filter((p) => (qty[p.id] || 0) > 0).map((p) => ({ p, n: qty[p.id] })),
    [products, qty],
  );
  const total = lines.reduce((s, l) => s + l.p.price * l.n, 0);
  const count = lines.reduce((s, l) => s + l.n, 0);
  const minPrice = products.length ? Math.min(...products.map((p) => p.price)) : null;
  const hasCombo = products.some((p) => p.kind === "combo");

  async function buy() {
    if (!lines.length) return;
    setMsg(null); setQr(null); setTickets([]); setBusy(true);
    try {
      const created = await api<{ order: { id: string } }>("/api/orders", {
        body: {
          channel: "web",
          useDate: new Date().toISOString().slice(0, 10),
          items: lines.map((l) => ({ productId: l.p.id, qty: l.n })),
        },
      });
      if (!created.ok) {
        setMsg({ kind: "error", text: created.error || "Cần đăng nhập / đăng ký trước khi mua vé" });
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
      setBusy(false);
    }
  }

  async function showTicket(list: PaidTicket[]) {
    setPending(null);
    setTickets(list);
    setQty({});
    const t = list[0];
    if (!t) return;
    const q = await api<{ qr: string }>(`/api/tickets/${t.ticketCode}/qr`);
    setQr(q.qr ?? null);
    setMsg({ kind: "success", text: `Thanh toán thành công — đã phát hành ${list.length} vé. Vé cũng được gửi qua email.` });
  }

  return (
    <div className="em">
      <header className="em-top">
        <Link href="/shop" className="em-logo">TAK<span>Ticket</span></Link>
        <nav className="em-nav" aria-label="Điều hướng trang bán vé">
          <a href="#gia-ve">Giá vé</a>
          <a href="#trai-nghiem">Trải nghiệm</a>
          <a href="#quy-trinh">Quy trình</a>
          <a href="#hoi-dap">Hỏi đáp</a>
          <Link href="/my-tickets">Vé của tôi</Link>
        </nav>
        <Link href="/login" className="em-btn em-acc" style={{ padding: "10px 16px" }}>Nhân viên đăng nhập</Link>
      </header>

      <section className="em-hero">
        <span className="em-chip">Đặt vé online · vào cổng bằng QR</span>
        <h1>Một ngày xanh mát<br />cho cả gia đình</h1>
        <p className="em-sub">
          Chọn vé, thanh toán VietQR và nhận vé điện tử ngay trên điện thoại.
          Tới nơi chỉ cần đưa mã QR tại cổng, không xếp hàng mua vé tại quầy.
        </p>
        <div className="em-stats">
          <div className="em-stat"><b>{products.length || "—"}</b><span>loại vé đang bán</span></div>
          <div className="em-stat"><b>{minPrice !== null ? money(minPrice) : "—"}</b><span>giá vé từ</span></div>
          <div className="em-stat"><b>VietQR</b><span>thanh toán mọi ngân hàng</span></div>
          <div className="em-stat"><b>QR</b><span>vào cổng không cần in vé</span></div>
        </div>
        <EmeraldScene />
      </section>
      <div className="em-marquee">
        {hasCombo ? "Có combo tiết kiệm cho gia đình · " : ""}Thanh toán VietQR tự xác nhận · Vé gửi qua email · Xem vé trên điện thoại ở mục Vé của tôi
      </div>

      <main className="em-body">
        {!me ? (
          <form
            className="em-card"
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
            <div className="em-lab">Bước 1 · Tài khoản nhận vé</div>
            <h2 className="em-sec">Đăng ký nhanh để mua vé</h2>
            <div className="grid md:grid-cols-4 gap-3 mt-3 items-end">
              <TextField label="Họ tên" autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              <TextField label="Tài khoản" autoComplete="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
              <TextField label="Số điện thoại" type="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              <Button type="submit" variant="primary" loading={registering} icon={<UserPlus size={18} aria-hidden="true" />}>
                Đăng ký &amp; vào
              </Button>
            </div>
          </form>
        ) : (
          <p className="em-muted" style={{ marginTop: 4 }}>Xin chào, <b>{me.username}</b> — chọn vé bên dưới rồi thanh toán VietQR.</p>
        )}

        {pending ? (
          <div style={{ marginTop: 14 }}>
            <PaymentQr key={pending.paymentId} qr={pending} onPaid={(t) => void showTicket(t)} onClose={() => setPending(null)} />
          </div>
        ) : null}
        {msg ? <div style={{ marginTop: 14 }}><Notice kind={msg.kind}>{msg.text}</Notice></div> : null}
        {tickets.length ? (
          <section className="em-card" aria-label="Vé điện tử đã phát hành" style={{ background: "linear-gradient(135deg,#0b5c43,#0e7c5b 60%,#35b58a)", color: "#fff" }}>
            <span className="em-chip">Sẵn sàng vào cổng</span>
            <h2 className="em-sec" style={{ color: "#fff" }}>Vé của bạn ({tickets.length})</h2>
            <ul style={{ margin: "8px 0", paddingLeft: 18 }}>
              {tickets.map((t) => <li key={t.ticketCode}><b>{t.ticketCode}</b></li>)}
            </ul>
            {qr ? <QrImage src={qr} size={192} label="Mã QR vé đầu tiên" /> : null}
            <div style={{ marginTop: 12 }}>
              <Link href="/my-tickets" className="em-btn em-acc">Xem tất cả vé của tôi</Link>
            </div>
          </section>
        ) : null}

        <section id="gia-ve" style={{ marginTop: 26 }} aria-labelledby="gia-ve-title">
          <div className="em-lab">Bước 2 · Chọn vé hôm nay</div>
          <h2 id="gia-ve-title" className="em-sec">Giá vé &amp; combo</h2>
          <div className="em-grid">
            <div>
              {products.map((p) => (
                <article key={p.id} className={`em-card em-ticket ${p.kind === "combo" ? "em-hot" : ""}`} aria-label={p.name}>
                  {p.kind === "combo" ? <span className="em-badge">Combo tiết kiệm</span> : null}
                  <div style={{ minWidth: 0 }}>
                    <h3 style={{ fontSize: 17, fontWeight: 850, overflowWrap: "anywhere" }}>{p.name}</h3>
                    <div className="em-muted">{kindLabel(p)}</div>
                    <div className="em-price" style={{ marginTop: 4 }}>{money(p.price)}</div>
                  </div>
                  <QtyControl label={p.name} value={qty[p.id] || 0} onChange={(v) => setQty({ ...qty, [p.id]: v })} />
                </article>
              ))}
              {loaded && products.length === 0 ? (
                <div className="em-empty">
                  <b>Chưa có loại vé nào đang bán</b>
                  <p className="em-muted">Quản trị viên cần tạo và bật sản phẩm vé trước khi bán online.</p>
                </div>
              ) : null}
              {!loaded ? <div className="em-empty">Đang tải danh sách vé…</div> : null}
              <div className="em-feats">
                <div className="em-feat"><b>Vào cổng bằng QR</b>Không in giấy, không xếp hàng mua vé</div>
                <div className="em-feat"><b>Thanh toán an toàn</b>VietQR chính chủ, đối soát tự động</div>
                <div className="em-feat"><b>Vé về email &amp; điện thoại</b>Xem lại mọi lúc ở Vé của tôi</div>
              </div>
            </div>
            <aside className="em-card" aria-label="Tóm tắt đơn">
              <h3 style={{ fontWeight: 900 }}>Tóm tắt đơn</h3>
              {lines.length ? lines.map(({ p, n }) => (
                <div key={p.id} className="em-ticket" style={{ marginTop: 10 }}>
                  <span style={{ overflowWrap: "anywhere" }}>{p.name} × {n}</span><b>{money(p.price * n)}</b>
                </div>
              )) : <p className="em-muted" style={{ marginTop: 10 }}>Chưa chọn vé nào. Bấm nút + ở loại vé bạn muốn mua.</p>}
              <div className="em-perf" />
              <div className="em-ticket"><span>Tổng cộng</span><span className="em-price">{money(total)}</span></div>
              <button type="button" className="em-btn em-pri" style={{ width: "100%", padding: 16, marginTop: 14 }} disabled={!lines.length || busy || !!pending} onClick={() => void buy()}>
                {busy ? "Đang tạo mã thanh toán…" : "Thanh toán VietQR"}
              </button>
              <p className="em-muted" style={{ textAlign: "center", marginTop: 10 }}>Nhận vé điện tử ngay sau khi thanh toán thành công</p>
            </aside>
          </div>
        </section>

        <section id="trai-nghiem" style={{ marginTop: 30 }} aria-labelledby="trai-nghiem-title">
          <div className="em-lab">Trải nghiệm nổi bật</div>
          <h2 id="trai-nghiem-title" className="em-sec">Chơi gì trong một ngày?</h2>
          <div className="em-gal">
            {EXPERIENCES.map((x) => (
              <article key={x.name} className="em-exp" style={{ background: x.bg }}>
                <b>{x.name}</b><span>{x.desc}</span>
              </article>
            ))}
          </div>
        </section>

        <div className="em-grid" style={{ marginTop: 26 }}>
          <section id="quy-trinh" className="em-card" aria-labelledby="quy-trinh-title">
            <div className="em-lab">Quy trình</div>
            <h2 id="quy-trinh-title" className="em-sec">Từ đặt vé tới vào cổng</h2>
            <div className="em-tl">
              <div><b>Bước 1</b><span>Chọn loại vé và số lượng, kiểm tra tổng tiền.</span></div>
              <div><b>Bước 2</b><span>Quét VietQR bằng ứng dụng ngân hàng, hệ thống tự xác nhận.</span></div>
              <div><b>Bước 3</b><span>Nhận vé điện tử qua email và mục Vé của tôi.</span></div>
              <div><b>Bước 4</b><span>Đưa mã QR tại cổng soát vé để vào.</span></div>
            </div>
          </section>
          <section className="em-card" aria-label="Vì sao mua vé online">
            <div className="em-lab">Vì sao mua online</div>
            <h2 className="em-sec">Nhanh và chủ động hơn</h2>
            <div className="em-tl">
              <div><b>Nhanh</b><span>Không chờ xếp hàng tại quầy bán vé.</span></div>
              <div><b>Rõ giá</b><span>Giá từng loại vé hiển thị trước khi thanh toán.</span></div>
              <div><b>Dễ giữ</b><span>Vé nằm trong điện thoại, mở lại bất cứ lúc nào.</span></div>
            </div>
          </section>
        </div>

        <section id="hoi-dap" className="em-card" style={{ marginTop: 16 }} aria-labelledby="hoi-dap-title">
          <div className="em-lab">Hỏi đáp nhanh</div>
          <h2 id="hoi-dap-title" className="em-sec">Câu hỏi thường gặp</h2>
          <div className="em-tl">
            {FAQ.map((f) => (
              <div key={f.q}><b>Hỏi</b><span><b>{f.q}</b><br />{f.a}</span></div>
            ))}
          </div>
        </section>
      </main>

      <div className="em-sticky">
        <div><b>{money(total)}</b> <span style={{ opacity: 0.88 }}>· {count} vé hôm nay</span></div>
        <button type="button" className="em-btn em-acc" disabled={!lines.length || busy || !!pending} onClick={() => void buy()}>
          Mua vé ngay
        </button>
      </div>
      <footer className="em-foot">
        <b style={{ color: "#fff" }}>TAK Ticket</b> · Bán vé online, phát hành vé điện tử và soát cổng bằng QR.<br />
        Giá vé hiển thị theo danh mục đang bán; chính sách đổi/hoàn vé theo quy định hiện hành của điểm đến.
      </footer>
    </div>
  );
}
