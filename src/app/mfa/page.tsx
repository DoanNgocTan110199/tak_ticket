"use client";

import { Button, Notice, TextField } from "@/components/ui";
import { ShieldCheck } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type Status = { username: string; role: string; required: boolean; enrolled: boolean };

export default function MfaPage() {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/auth/mfa")
      .then((r) => r.json())
      .then((d) => (d.ok ? setStatus(d) : setError(d.error || "Chưa đăng nhập")))
      .catch(() => setError("Không tải được trạng thái xác thực hai lớp"));
  }, []);

  async function startEnroll() {
    setError(null);
    setLoading(true);
    const res = await fetch("/api/auth/mfa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "start-enroll" }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setLoading(false);
    if (!res || !data.ok) {
      setError(data.error || "Không bắt đầu được cài đặt");
      return;
    }
    setQr(data.qr);
    setSecret(data.secret);
  }

  async function confirm() {
    setError(null);
    setLoading(true);
    const res = await fetch("/api/auth/mfa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "confirm-enroll", code }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setLoading(false);
    if (!res || !data.ok) {
      setError(data.error || "Mã xác thực không đúng");
      return;
    }
    setDone(true);
    router.replace("/");
    router.refresh();
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <section className="card w-full max-w-md form-grid">
        <div>
          <h1 className="flex items-center gap-2">
            <ShieldCheck size={26} weight="fill" aria-hidden="true" style={{ color: "var(--color-accent-text)" }} />
            Xác thực hai lớp
          </h1>
          <p className="muted mt-1">
            {status
              ? status.enrolled
                ? `Tài khoản ${status.username} đã bật xác thực hai lớp.`
                : status.required
                  ? `Tài khoản ${status.username} bắt buộc cài đặt xác thực hai lớp trước khi dùng hệ thống.`
                  : `Tài khoản ${status.username} có thể bật thêm xác thực hai lớp để an toàn hơn.`
              : "Đang tải…"}
          </p>
        </div>
        {error ? <Notice kind="error">{error}</Notice> : null}
        {done ? <Notice kind="success">Đã bật xác thực hai lớp, đang vào hệ thống…</Notice> : null}
        {status && !status.enrolled && !qr ? (
          <>
            <p className="hint">
              Chuẩn bị ứng dụng xác thực trên điện thoại (Google Authenticator, Microsoft Authenticator…), rồi bấm bắt
              đầu để nhận mã QR.
            </p>
            <Button type="button" variant="primary" size="lg" loading={loading} onClick={startEnroll}>
              Bắt đầu cài đặt
            </Button>
          </>
        ) : null}
        {qr ? (
          <>
            <p className="hint">1. Quét mã QR này bằng ứng dụng xác thực.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="Mã QR cài đặt xác thực hai lớp" width={220} height={220} />
            {secret ? (
              <p className="hint">
                Không quét được thì nhập tay khoá này vào ứng dụng: <strong>{secret}</strong>
              </p>
            ) : null}
            <p className="hint">2. Nhập mã 6 số ứng dụng hiển thị để xác nhận.</p>
            <TextField
              label="Mã xác thực 6 số"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              required
            />
            <Button type="button" variant="primary" size="lg" loading={loading} onClick={confirm}>
              Xác nhận và bật
            </Button>
          </>
        ) : null}
        {status?.enrolled ? (
          <Button type="button" variant="primary" size="lg" onClick={() => router.replace("/")}>
            Vào hệ thống
          </Button>
        ) : null}
      </section>
    </main>
  );
}
