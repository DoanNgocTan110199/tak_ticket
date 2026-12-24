"use client";

import { AppShell } from "@/components/app-shell";
import { api, Button, Notice, PageHeader } from "@/components/ui";
import { Copy, ShieldCheck, SignOut, UserCircle } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";

type Profile = {
  username: string; name: string; role: string; active: boolean;
  site: { id: string; name: string } | null;
  mustChangePassword: boolean;
  assignments: { id: string; roleName: string; siteName: string | null; counterName: string | null; laneName: string | null }[];
  mfa: { enabled: boolean; enrolled: boolean; required: boolean; enrollable: boolean };
};

const LEGACY_LABEL: Record<string, string> = {
  admin: "Quản trị", cashier: "Thu ngân", operator: "Soát cổng",
  tech: "Kỹ thuật", agent: "Đại lý", customer: "Khách",
};

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [name, setName] = useState("");
  const [pwd, setPwd] = useState({ current: "", next: "", confirm: "" });
  const [enroll, setEnroll] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [disableCode, setDisableCode] = useState("");

  const load = useCallback(async () => {
    const d = await api<{ profile: Profile }>("/api/auth/profile");
    if (d.error || !d.profile) { setMsg({ kind: "error", text: d.error || "Không tải được hồ sơ" }); setLoaded(true); return; }
    setProfile(d.profile); setName(d.profile.name); setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function run(fn: () => Promise<{ error?: string; note?: string }>, success: string) {
    setBusy(true); setMsg(null);
    const d = await fn();
    setBusy(false);
    if (d.error) { setMsg({ kind: "error", text: d.error }); return false; }
    setMsg({ kind: "success", text: d.note || success });
    await load();
    return true;
  }

  return (
    <AppShell>
      <PageHeader
        title="Hồ sơ của tôi"
        subtitle="Thông tin tài khoản đang đăng nhập, đổi mật khẩu và xác thực hai lớp."
        icon={<UserCircle size={26} aria-hidden="true" />}
      />
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {!loaded ? <p className="muted">Đang tải hồ sơ…</p> : !profile ? (
        <Notice kind="error">Không tải được hồ sơ. Hãy đăng nhập lại rồi thử lại.</Notice>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border p-4" aria-label="Thông tin tài khoản">
            <h2 className="text-lg font-bold">Thông tin tài khoản</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div><dt className="muted">Họ tên</dt><dd className="break-words font-semibold">{profile.name}</dd></div>
              <div><dt className="muted">Tên đăng nhập</dt><dd className="break-words font-semibold">{profile.username}</dd></div>
              <div>
                <dt className="muted">Vai trò và phạm vi làm việc</dt>
                <dd className="break-words font-semibold">
                  {profile.assignments.length > 0
                    ? profile.assignments.map((a) => `${a.roleName} · ${a.siteName ?? "Toàn hệ thống"}${a.counterName ? ` · ${a.counterName}` : ""}${a.laneName ? ` · ${a.laneName}` : ""}`).join(" | ")
                    : `${LEGACY_LABEL[profile.role] ?? profile.role} · ${profile.site?.name ?? "Toàn hệ thống"}`}
                </dd>
              </div>
              <div><dt className="muted">Trạng thái</dt><dd className="font-semibold">{profile.active ? "Đang hoạt động" : "Đã khóa"}</dd></div>
              <div>
                <dt className="muted">Xác thực hai lớp</dt>
                <dd className="font-semibold">
                  {profile.mfa.enrolled ? "Đã bật" : "Chưa bật"}
                  {profile.mfa.required ? " · Vai trò này bắt buộc dùng" : ""}
                </dd>
              </div>
              {profile.mustChangePassword && (
                <div><dt className="muted">Mật khẩu</dt><dd className="font-semibold">Đang dùng mật khẩu tạm, cần đổi ngay bên dưới</dd></div>
              )}
            </dl>
            <div className="mt-4 border-t pt-3">
              <label className="text-sm">Sửa họ tên
                <input className="mt-1 w-full rounded-lg border p-2" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <p className="muted mt-1 text-sm">Vai trò và phạm vi làm việc do quản trị viên cấp, không tự thay đổi tại đây.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="primary" disabled={busy || !name.trim() || name.trim() === profile.name}
                  onClick={() => void run(() => api("/api/auth/profile", { method: "PATCH", body: { name: name.trim() } }), "Đã cập nhật họ tên.")}>
                  Lưu họ tên
                </Button>
                <Button disabled={busy} icon={<SignOut size={18} aria-hidden="true" />} onClick={async () => {
                  await fetch("/api/auth/logout", { method: "POST" });
                  router.replace("/login");
                }}>Đăng xuất</Button>
              </div>
            </div>
          </section>

          <div className="space-y-4">
            <section className="rounded-2xl border p-4" aria-label="Đổi mật khẩu">
              <h2 className="text-lg font-bold">Đổi mật khẩu</h2>
              <div className="mt-3 space-y-3">
                <label className="block text-sm">Mật khẩu hiện tại
                  <input type="password" autoComplete="current-password" className="mt-1 w-full rounded-lg border p-2"
                    value={pwd.current} onChange={(e) => setPwd({ ...pwd, current: e.target.value })} />
                </label>
                <label className="block text-sm">Mật khẩu mới
                  <input type="password" autoComplete="new-password" className="mt-1 w-full rounded-lg border p-2"
                    value={pwd.next} onChange={(e) => setPwd({ ...pwd, next: e.target.value })} />
                  <span className="muted mt-1 block">Tối thiểu 8 ký tự, có cả chữ và số.</span>
                </label>
                <label className="block text-sm">Nhập lại mật khẩu mới
                  <input type="password" autoComplete="new-password" className="mt-1 w-full rounded-lg border p-2"
                    value={pwd.confirm} onChange={(e) => setPwd({ ...pwd, confirm: e.target.value })} />
                </label>
              </div>
              <Button variant="primary" className="mt-3" disabled={busy || !pwd.current || !pwd.next} onClick={async () => {
                if (pwd.next !== pwd.confirm) { setMsg({ kind: "error", text: "Mật khẩu mới nhập lại chưa khớp." }); return; }
                const okk = await run(() => api("/api/auth/change-password", {
                  body: { currentPassword: pwd.current, newPassword: pwd.next },
                }), "Đã đổi mật khẩu. Các phiên đăng nhập khác đã bị đăng xuất.");
                if (okk) setPwd({ current: "", next: "", confirm: "" });
              }}>Đổi mật khẩu</Button>
            </section>

            <section className="rounded-2xl border p-4" aria-label="Xác thực hai lớp">
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <ShieldCheck size={20} aria-hidden="true" /> Xác thực hai lớp
              </h2>
              {!profile.mfa.enrollable ? (
                <p className="muted mt-2 text-sm">Vai trò của bạn không dùng xác thực hai lớp.</p>
              ) : profile.mfa.enrolled ? (
                <>
                  <p className="mt-2 text-sm">
                    Đang bật. Mỗi lần đăng nhập bạn nhập thêm mã 6 số từ ứng dụng xác thực.
                    {profile.mfa.required ? " Vai trò của bạn bắt buộc dùng nên không tự tắt được; mất điện thoại hãy liên hệ quản trị viên để đặt lại." : ""}
                  </p>
                  {!profile.mfa.required && (
                    <div className="mt-3">
                      <label className="block text-sm">Mã xác thực hiện tại để tắt
                        <input inputMode="numeric" autoComplete="one-time-code" className="mt-1 w-full rounded-lg border p-2"
                          value={disableCode} onChange={(e) => setDisableCode(e.target.value)} placeholder="6 số" />
                      </label>
                      <Button variant="danger" className="mt-2" disabled={busy || disableCode.trim().length < 6} onClick={async () => {
                        if (!window.confirm("Tắt xác thực hai lớp? Bạn sẽ bị đăng xuất và phải đăng nhập lại.")) return;
                        const okk = await run(() => api("/api/auth/profile", { body: { action: "mfa_disable", code: disableCode.trim() } }), "Đã tắt xác thực hai lớp.");
                        if (okk) router.replace("/login");
                      }}>Tắt xác thực hai lớp</Button>
                    </div>
                  )}
                </>
              ) : enroll ? (
                <div className="mt-3">
                  <p className="text-sm">Quét mã bằng ứng dụng xác thực, hoặc nhập tay khóa bên dưới. Khóa chỉ hiện lần này.</p>
                  {enroll.qr && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={enroll.qr} alt="Mã QR cài đặt xác thực hai lớp" className="mt-2 h-44 w-44 rounded-lg bg-white p-2" />
                  )}
                  <p className="mt-2 break-all text-sm">Khóa cài đặt: <strong>{enroll.secret}</strong></p>
                  <Button size="sm" className="mt-2" icon={<Copy size={16} aria-hidden="true" />} onClick={async () => {
                    try { await navigator.clipboard.writeText(enroll.secret); setMsg({ kind: "success", text: "Đã sao chép khóa cài đặt." }); }
                    catch { setMsg({ kind: "error", text: "Trình duyệt không cho sao chép tự động, hãy chép tay khóa ở trên." }); }
                  }}>Sao chép khóa</Button>
                  <label className="mt-3 block text-sm">Mã 6 số trên ứng dụng
                    <input inputMode="numeric" autoComplete="one-time-code" className="mt-1 w-full rounded-lg border p-2"
                      value={code} onChange={(e) => setCode(e.target.value)} placeholder="6 số" />
                  </label>
                  <div className="mt-2 flex gap-2">
                    <Button variant="primary" disabled={busy || code.trim().length < 6} onClick={async () => {
                      const okk = await run(() => api("/api/auth/profile", { body: { action: "mfa_confirm", code: code.trim() } }), "Đã bật xác thực hai lớp.");
                      if (okk) { setEnroll(null); setCode(""); }
                    }}>Xác nhận bật</Button>
                    <Button disabled={busy} onClick={() => { setEnroll(null); setCode(""); }}>Hủy</Button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="mt-2 text-sm">
                    Chưa bật. Bật để mỗi lần đăng nhập nhập thêm mã 6 số từ ứng dụng xác thực trên điện thoại.
                    {profile.mfa.required ? " Vai trò của bạn bắt buộc bật." : ""}
                  </p>
                  <Button variant="primary" className="mt-3" disabled={busy} onClick={async () => {
                    setBusy(true); setMsg(null);
                    const d = await api<{ secret: string; otpauthUri: string }>("/api/auth/profile", { body: { action: "mfa_start" } });
                    setBusy(false);
                    if (d.error || !d.secret) { setMsg({ kind: "error", text: d.error || "Không bắt đầu được cài đặt" }); return; }
                    const qr = await QRCode.toDataURL(d.otpauthUri, { width: 220, margin: 1 }).catch(() => "");
                    setEnroll({ secret: d.secret, qr });
                  }}>Bật xác thực hai lớp</Button>
                </>
              )}
            </section>
          </div>
        </div>
      )}
    </AppShell>
  );
}
