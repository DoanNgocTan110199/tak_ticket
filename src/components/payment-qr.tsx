"use client";

import { money } from "@/components/app-shell";
import { api, Button, Notice, TextField } from "@/components/ui";
import { Check, Copy, Lightning, QrCode, SealCheck, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";

export type QrInfo = {
  paymentId: string;
  orderCode: string;
  amount: number;
  content: string;
  bankBin: string;
  bankName: string;
  accountNo: string;
  accountName: string;
  expiresAt: string;
  payload: string;
  dataUrl: string;
  simulateAllowed: boolean;
};

export type PaidTicket = { ticketCode: string; status: string };

type PaymentStatus = {
  status: string;
  order: { code: string; status: string };
  tickets: PaidTicket[];
};

const secondsLeft = (iso: string) => Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-sm btn-ghost icon-btn"
      aria-label={`Sao chép ${label}`}
      title={`Sao chép ${label}`}
      onClick={async () => {
        await navigator.clipboard?.writeText(value).catch(() => null);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    </button>
  );
}

/**
 * Màn hình chờ chuyển khoản VietQR: hỏi trạng thái mỗi 2,5 giây; tiền về (webhook SePay/Casso)
 * thì gọi onPaid với danh sách vé đã phát hành.
 */
export function PaymentQr({
  qr,
  onPaid,
  onClose,
  allowManualConfirm = false,
}: {
  qr: QrInfo;
  onPaid: (tickets: PaidTicket[], orderCode: string) => void;
  onClose?: () => void;
  allowManualConfirm?: boolean;
}) {
  const [status, setStatus] = useState("pending");
  const [left, setLeft] = useState(() => secondsLeft(qr.expiresAt));
  const [busy, setBusy] = useState<"sim" | "confirm" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [note, setNote] = useState("");
  const onPaidRef = useRef(onPaid);
  const done = useRef(false);

  useEffect(() => {
    onPaidRef.current = onPaid;
  }, [onPaid]);

  const apply = useCallback((p: PaymentStatus | undefined) => {
    if (!p || done.current) return;
    setStatus(p.status);
    if (p.status === "success" && p.tickets.length) {
      done.current = true;
      onPaidRef.current(p.tickets, p.order.code);
    }
  }, []);

  useEffect(() => {
    const tick = setInterval(() => setLeft(secondsLeft(qr.expiresAt)), 1000);
    const poll = setInterval(async () => {
      if (done.current) return;
      const res = await api<{ payment: PaymentStatus }>(`/api/payments/${qr.paymentId}`);
      if (res.ok) apply(res.payment);
    }, 2500);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [qr.paymentId, qr.expiresAt, apply]);

  async function simulate() {
    setBusy("sim");
    setError(null);
    const res = await api<{ payment: PaymentStatus }>(`/api/payments/${qr.paymentId}/simulate`, { body: {} });
    setBusy(null);
    if (!res.ok) return setError(res.error || "Giả lập thất bại");
    apply(res.payment);
  }

  async function confirmManual() {
    setBusy("confirm");
    setError(null);
    const res = await api<{ payment: PaymentStatus }>(`/api/payments/${qr.paymentId}/confirm`, { body: { note } });
    setBusy(null);
    if (!res.ok) return setError(res.error || "Không xác nhận được");
    apply(res.payment);
  }

  const expired = status === "expired" || status === "failed" || (status === "pending" && left === 0);

  return (
    <section className="card pay-card" aria-labelledby={`pay-${qr.paymentId}`}>
      <h2 id={`pay-${qr.paymentId}`} className="card-title">
        <QrCode size={18} aria-hidden="true" />
        Chuyển khoản VietQR — đơn <span className="mono">{qr.orderCode}</span>
      </h2>
      <div className="pay-panel">
        <div className="pay-qr">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr.dataUrl} alt={`Mã VietQR thanh toán ${money(qr.amount)}`} width={232} height={232} style={{ opacity: expired ? 0.25 : 1 }} />
          <span className="hint">Quét bằng app ngân hàng bất kỳ</span>
        </div>
        <div className="flex flex-col gap-3 min-w-0">
          <dl className="kv">
            <dt>Ngân hàng</dt>
            <dd>{qr.bankName}</dd>
            <dt>Số tài khoản</dt>
            <dd>
              <span className="mono nowrap">{qr.accountNo}</span>
              <CopyButton value={qr.accountNo} label="số tài khoản" />
            </dd>
            <dt>Chủ tài khoản</dt>
            <dd>{qr.accountName}</dd>
            <dt>Số tiền</dt>
            <dd>
              <span className="text-xl font-bold nowrap">{money(qr.amount)}</span>
              <CopyButton value={String(qr.amount)} label="số tiền" />
            </dd>
            <dt>Nội dung CK</dt>
            <dd>
              <span className="pay-code">{qr.content}</span>
              <CopyButton value={qr.content} label="nội dung chuyển khoản" />
            </dd>
          </dl>
          <p className="hint" style={{ marginTop: 0 }}>
            Giữ nguyên nội dung chuyển khoản để hệ thống tự xác nhận và phát hành vé.
          </p>

          <div aria-live="polite">
            {status === "success" ? (
              <Notice kind="success">Đã nhận tiền — đang phát hành vé…</Notice>
            ) : expired ? (
              <Notice kind="error">Phiên thanh toán đã hết hạn. Tạo đơn mới hoặc liên hệ thu ngân nếu đã chuyển tiền.</Notice>
            ) : (
              <div className="pay-wait">
                <span className="spinner-inline" aria-hidden="true" />
                <span>
                  Đang chờ tiền về… còn <span className="countdown">{mmss(left)}</span>
                </span>
              </div>
            )}
          </div>
          {error ? <Notice kind="error">{error}</Notice> : null}

          {confirmOpen && allowManualConfirm ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void confirmManual();
              }}
            >
              <TextField
                label="Lý do xác nhận thủ công"
                hint="VD: Đã kiểm tra sao kê VCB lúc 10:32, mã GD FT123…"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                required
                minLength={5}
                autoFocus
              />
              <div className="flex gap-2">
                <Button type="submit" variant="primary" size="sm" loading={busy === "confirm"} disabled={busy !== null}>
                  Xác nhận đã nhận tiền
                </Button>
                <Button type="button" size="sm" onClick={() => setConfirmOpen(false)}>
                  Thôi
                </Button>
              </div>
            </form>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {qr.simulateAllowed && !expired && status !== "success" ? (
              <Button
                variant="primary"
                icon={<Lightning size={16} aria-hidden="true" />}
                loading={busy === "sim"}
                disabled={busy !== null}
                onClick={simulate}
                title="Môi trường demo: giả lập ngân hàng báo tiền vào đúng nội dung CK"
              >
                Giả lập tiền về
              </Button>
            ) : null}
            {allowManualConfirm && status !== "success" && !confirmOpen ? (
              <Button icon={<SealCheck size={16} aria-hidden="true" />} disabled={busy !== null} onClick={() => setConfirmOpen(true)}>
                Xác nhận thủ công
              </Button>
            ) : null}
            {onClose ? (
              <Button variant="ghost" icon={<X size={16} aria-hidden="true" />} onClick={onClose}>
                {expired ? "Đóng" : "Đổi phương thức / đóng"}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
