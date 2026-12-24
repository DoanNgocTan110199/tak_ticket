"use client";

import { Button, Notice, TextField } from "@/components/ui";
import { SignIn, Ticket } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function LoginPage() {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("admin123");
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
            body: JSON.stringify({ username, password }),
          }).catch(() => null);
          const data = res ? await res.json().catch(() => ({})) : {};
          setLoading(false);
          if (!res || !res.ok) {
            setError(data.error || "Đăng nhập thất bại");
            return;
          }
          router.replace("/");
        }}
      >
        <div>
          <h1 className="flex items-center gap-2">
            <Ticket size={26} weight="fill" aria-hidden="true" style={{ color: "var(--color-accent-text)" }} />
            TAK Ticket
          </h1>
          <p className="muted mt-1">Đăng nhập hệ thống quản lý vé</p>
        </div>
        {error ? <Notice kind="error">{error}</Notice> : null}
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
        <Button type="submit" variant="primary" size="lg" loading={loading} icon={<SignIn size={20} aria-hidden="true" />}>
          Đăng nhập
        </Button>
        <p className="hint">
          Demo: admin/admin123 · cashier/cashier123 · operator/operator123 · tech/tech123 · agent/agent123
        </p>
      </form>
    </main>
  );
}
