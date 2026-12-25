"use client";

import { Button, Notice, TextField } from "@/components/ui";
import { LockKey } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function ChangePasswordPage() {
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <form
        className="card w-full max-w-md form-grid"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          if (next !== confirm) {
            setError("Mật khẩu nhập lại không khớp");
            return;
          }
          setLoading(true);
          const res = await fetch("/api/auth/change-password", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ currentPassword: current, newPassword: next }),
          }).catch(() => null);
          const data = res ? await res.json().catch(() => ({})) : {};
          setLoading(false);
          if (!res || !res.ok || !data.ok) {
            setError(data.error || "Đổi mật khẩu thất bại");
            return;
          }
          router.replace("/");
          router.refresh();
        }}
      >
        <div>
          <h1 className="flex items-center gap-2">
            <LockKey size={26} weight="fill" aria-hidden="true" style={{ color: "var(--color-accent-text)" }} />
            Đổi mật khẩu
          </h1>
          <p className="muted mt-1">
            Tài khoản đang dùng mật khẩu tạm. Hãy đặt mật khẩu mới trước khi sử dụng hệ thống.
          </p>
        </div>
        {error ? <Notice kind="error">{error}</Notice> : null}
        <TextField
          label="Mật khẩu hiện tại"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          required
          autoFocus
        />
        <TextField
          label="Mật khẩu mới"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          hint="Tối thiểu 8 ký tự, gồm cả chữ và số."
          value={next}
          onChange={(e) => setNext(e.target.value)}
          required
        />
        <TextField
          label="Nhập lại mật khẩu mới"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
        />
        <Button type="submit" variant="primary" size="lg" loading={loading}>
          Đổi mật khẩu
        </Button>
      </form>
    </main>
  );
}
