"use client";

import { Button, Notice, TextField } from "@/components/ui";
import { ShieldCheck, SignIn, Ticket } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function LoginPage() {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("admin123");
  const [totp, setTotp] = useState("");
  const [needTotp, setNeedTotp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <form
        className="card w-full max-w-md form-grid"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          setLoading(true);
          const res = await fetch("/api/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password, totp: needTotp ? totp : undefined }),
          }).catch(() => null);
          const data = res ? await res.json().catch(() => ({})) : {};
          setLoading(false);
          if (data.mfaRequired) {
            setNeedTotp(true);
            setError(null);
            return;
          }
          if (!res || !res.ok || !data.ok) {
            setError(data.error || "Đăng nhập thất bại");
            return;
          }
          router.replace(data.mfaEnrollRequired ? "/mfa" : data.mustChangePassword ? "/change-password" : "/");
        }}
      >
        <div>
          <h1 className="flex items-center gap-2">
            <Ticket size={26} weight="fill" aria-hidden="true" style={{ color: "var(--color-accent-text)" }} />
            TAK Ticket
          </h1>
          <p className="muted mt-1">
            {needTotp ? "Bước 2: nhập mã xác thực trên điện thoại" : "Đăng nhập hệ thống quản lý vé"}
          </p>
        </div>
        {error ? <Notice kind="error">{error}</Notice> : null}
        {needTotp ? (
          <>
            <Notice kind="info">
              Mở ứng dụng xác thực (Google Authenticator, Microsoft Authenticator…) và nhập mã 6 số của tài khoản này.
            </Notice>
            <TextField
              label="Mã xác thực 6 số"
              name="totp"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={totp}
              onChange={(e) => setTotp(e.target.value.replace(/\D/g, ""))}
              required
              autoFocus
            />
          </>
        ) : (
          <>
            <TextField
              label="Tài khoản"
              name="username"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
            <TextField
              label="Mật khẩu"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </>
        )}
        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={loading}
          icon={needTotp ? <ShieldCheck size={20} aria-hidden="true" /> : <SignIn size={20} aria-hidden="true" />}
        >
          {needTotp ? "Xác nhận mã" : "Đăng nhập"}
        </Button>
        {!needTotp ? (
          <p className="hint">
            Demo: admin/admin123 · cashier/cashier123 · operator/operator123 · tech/tech123 · agent/agent123
          </p>
        ) : null}
      </form>
    </main>
  );
}
