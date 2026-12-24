"use client";

import { AppShell } from "@/components/app-shell";
import { api, Button, Notice, PageHeader } from "@/components/ui";
import { Copy, Lock, LockOpen, Plus, UserCircle, Users } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useState } from "react";

type Assignment = { id: string; roleId: string; roleCode: string; roleName: string; siteId: string | null; counterId: string | null; laneId: string | null };
type UserRow = {
  id: string; username: string; name: string; role: string; siteId: string | null;
  active: boolean; mfaEnabled: boolean; mustChangePassword: boolean; assignments: Assignment[];
};
type Role = { id: string; code: string; name: string; isSystem: boolean };
type Opt = { id: string; name: string; siteId?: string };

const LEGACY_LABEL: Record<string, string> = {
  admin: "Quản trị", cashier: "Thu ngân", operator: "Soát cổng",
  tech: "Kỹ thuật", agent: "Đại lý", customer: "Khách",
};

export default function UsersPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [sites, setSites] = useState<Opt[]>([]);
  const [counters, setCounters] = useState<Opt[]>([]);
  const [lanes, setLanes] = useState<Opt[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [temp, setTemp] = useState<{ username: string; password: string } | null>(null);
  const [q, setQ] = useState("");
  const [filterRole, setFilterRole] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterSite, setFilterSite] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ username: "", name: "", roleId: "", siteId: "", counterId: "", laneId: "" });
  const [editing, setEditing] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ name: "", roleId: "", siteId: "", counterId: "", laneId: "" });

  const load = useCallback(async () => {
    const d = await api<{ items: UserRow[]; roles: Role[]; sites: Opt[]; counters: Opt[]; lanes: Opt[] }>("/api/users");
    if (d.error) { setMsg({ kind: "error", text: d.error }); setLoaded(true); return; }
    setUsers(d.items || []); setRoles(d.roles || []); setSites(d.sites || []);
    setCounters(d.counters || []); setLanes(d.lanes || []);
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const siteName = (id: string | null) => (id ? sites.find((s) => s.id === id)?.name ?? "Địa điểm" : "Toàn hệ thống");
  const counterName = (id: string | null) => (id ? counters.find((c) => c.id === id)?.name ?? "Quầy" : null);
  const laneName = (id: string | null) => (id ? lanes.find((l) => l.id === id)?.name ?? "Làn cổng" : null);

  const filtered = useMemo(() => users.filter((u) => {
    const text = `${u.username} ${u.name}`.toLowerCase();
    if (q && !text.includes(q.trim().toLowerCase())) return false;
    if (filterRole && u.role !== filterRole && !u.assignments.some((a) => a.roleId === filterRole)) return false;
    if (filterStatus === "active" && !u.active) return false;
    if (filterStatus === "locked" && u.active) return false;
    if (filterSite && u.siteId !== filterSite && !u.assignments.some((a) => a.siteId === filterSite)) return false;
    return true;
  }), [users, q, filterRole, filterStatus, filterSite]);

  async function act(fn: () => Promise<{ error?: string; tempPassword?: string; note?: string }>, success: string, username?: string) {
    setBusy(true); setMsg(null);
    const d = await fn();
    setBusy(false);
    if (d.error) { setMsg({ kind: "error", text: d.error }); return false; }
    if (d.tempPassword && username) setTemp({ username, password: d.tempPassword });
    setMsg({ kind: "success", text: d.note ? `${success} ${d.note}` : success });
    await load();
    return true;
  }

  function scopeFields(
    value: typeof form,
    set: (v: typeof form) => void,
    prefix: string,
  ) {
    return (
      <>
        <label className="text-sm">Vai trò
          <select className="mt-1 w-full rounded-lg border p-2" value={value.roleId}
            onChange={(e) => set({ ...value, roleId: e.target.value })}>
            <option value="">— Chọn vai trò —</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}{r.isSystem ? "" : " (tùy biến)"}</option>)}
          </select>
        </label>
        <label className="text-sm">Phạm vi địa điểm
          <select className="mt-1 w-full rounded-lg border p-2" value={value.siteId}
            onChange={(e) => set({ ...value, siteId: e.target.value, counterId: "" })}>
            <option value="">Toàn hệ thống</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="text-sm">Quầy (không bắt buộc)
          <select className="mt-1 w-full rounded-lg border p-2" value={value.counterId}
            onChange={(e) => set({ ...value, counterId: e.target.value })}>
            <option value="">Mọi quầy</option>
            {counters.filter((c) => !value.siteId || c.siteId === value.siteId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="text-sm">Làn cổng (không bắt buộc)
          <select className="mt-1 w-full rounded-lg border p-2" value={value.laneId}
            onChange={(e) => set({ ...value, laneId: e.target.value })}>
            <option value="">Mọi làn</option>
            {lanes.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <span className="hidden">{prefix}</span>
      </>
    );
  }

  return (
    <AppShell>
      <PageHeader
        title="Quản lý người dùng"
        subtitle="Tài khoản nhân viên, vai trò và phạm vi làm việc. Mật khẩu tạm chỉ hiện một lần, nhân viên bắt buộc đổi khi đăng nhập."
        icon={<Users size={26} aria-hidden="true" />}
        actions={!showCreate ? (
          <Button variant="primary" icon={<Plus size={18} aria-hidden="true" />} onClick={() => setShowCreate(true)}>Tạo tài khoản</Button>
        ) : null}
      />
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {temp && (
        <Notice kind="warn">
          <span className="break-words">
            Mật khẩu tạm của <strong>{temp.username}</strong>: <strong>{temp.password}</strong> — chỉ hiện lần này, hãy bàn giao ngay cho nhân viên.
          </span>
          <span className="mt-2 flex gap-2">
            <Button size="sm" icon={<Copy size={16} aria-hidden="true" />} onClick={async () => {
              try { await navigator.clipboard.writeText(temp.password); setMsg({ kind: "success", text: "Đã sao chép mật khẩu tạm." }); }
              catch { setMsg({ kind: "error", text: "Trình duyệt không cho sao chép tự động, hãy chép tay mật khẩu tạm ở trên." }); }
            }}>Sao chép</Button>
            <Button size="sm" onClick={() => setTemp(null)}>Đã bàn giao, ẩn đi</Button>
          </span>
        </Notice>
      )}

      {showCreate && (
        <section className="mb-4 rounded-2xl border p-4" aria-label="Tạo tài khoản nhân viên">
          <h2 className="text-lg font-bold">Tạo tài khoản nhân viên</h2>
          {roles.length === 0 && (
            <Notice kind="error">Chưa có vai trò nào trong hệ thống. Chạy npm run db:rbac trên máy chủ để đồng bộ vai trò hệ thống trước.</Notice>
          )}
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <label className="text-sm">Tên đăng nhập
              <input className="mt-1 w-full rounded-lg border p-2" value={form.username} autoComplete="off"
                onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="vd: thu.ngan1" />
            </label>
            <label className="text-sm">Họ tên
              <input className="mt-1 w-full rounded-lg border p-2" value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Họ tên nhân viên" />
            </label>
            {scopeFields(form, setForm, "create")}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" disabled={busy || !form.username.trim() || !form.roleId} onClick={async () => {
              const okk = await act(() => api("/api/users", {
                body: {
                  username: form.username.trim(), name: form.name.trim() || form.username.trim(),
                  roleId: form.roleId, siteId: form.siteId || null,
                  counterId: form.counterId || null, laneId: form.laneId || null, active: true,
                },
              }), "Đã tạo tài khoản.", form.username.trim());
              if (okk) { setForm({ username: "", name: "", roleId: "", siteId: "", counterId: "", laneId: "" }); setShowCreate(false); }
            }}>Tạo và cấp mật khẩu tạm</Button>
            <Button disabled={busy} onClick={() => setShowCreate(false)}>Hủy</Button>
          </div>
        </section>
      )}

      <section className="mb-4 grid gap-3 md:grid-cols-4" aria-label="Tìm kiếm và lọc tài khoản">
        <label className="text-sm">Tìm theo tên hoặc tên đăng nhập
          <input className="mt-1 w-full rounded-lg border p-2" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nhập để tìm…" />
        </label>
        <label className="text-sm">Vai trò
          <select className="mt-1 w-full rounded-lg border p-2" value={filterRole} onChange={(e) => setFilterRole(e.target.value)}>
            <option value="">Mọi vai trò</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <label className="text-sm">Trạng thái
          <select className="mt-1 w-full rounded-lg border p-2" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
            <option value="">Mọi trạng thái</option>
            <option value="active">Đang hoạt động</option>
            <option value="locked">Đã khóa</option>
          </select>
        </label>
        <label className="text-sm">Địa điểm
          <select className="mt-1 w-full rounded-lg border p-2" value={filterSite} onChange={(e) => setFilterSite(e.target.value)}>
            <option value="">Mọi địa điểm</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      </section>

      {!loaded ? <p className="muted">Đang tải danh sách tài khoản…</p>
        : users.length === 0 ? <Notice kind="info">Chưa có tài khoản nào. Bấm “Tạo tài khoản” để tạo nhân viên đầu tiên.</Notice>
        : filtered.length === 0 ? <Notice kind="info">Không có tài khoản nào khớp bộ lọc. Thử xóa bớt điều kiện lọc.</Notice>
        : (
          <ul className="space-y-2">
            {filtered.map((u) => (
              <li key={u.id} className="rounded-2xl border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-bold">
                      <UserCircle size={20} aria-hidden="true" />
                      <span className="break-words">{u.name}</span>
                      <span className="muted font-normal">({u.username})</span>
                    </div>
                    <div className="muted mt-1 break-words text-sm">
                      {u.assignments.length > 0
                        ? u.assignments.map((a) => `${a.roleName} · ${siteName(a.siteId)}${counterName(a.counterId) ? ` · ${counterName(a.counterId)}` : ""}${laneName(a.laneId) ? ` · ${laneName(a.laneId)}` : ""}`).join(" | ")
                        : `${LEGACY_LABEL[u.role] ?? u.role} · ${siteName(u.siteId)}`}
                    </div>
                    <div className="mt-1 text-sm">
                      {u.active ? "Đang hoạt động" : "Đã khóa"}
                      {" · "}{u.mfaEnabled ? "Đã bật xác thực hai lớp" : "Chưa bật xác thực hai lớp"}
                      {u.mustChangePassword ? " · Phải đổi mật khẩu khi đăng nhập" : ""}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={busy} onClick={() => {
                      setEditing(editing === u.id ? null : u.id);
                      const a = u.assignments[0];
                      setEditForm({
                        name: u.name, roleId: a?.roleId ?? "",
                        siteId: a?.siteId ?? u.siteId ?? "", counterId: a?.counterId ?? "", laneId: a?.laneId ?? "",
                      });
                    }}>Đổi vai trò / phạm vi</Button>
                    {u.active ? (
                      <Button size="sm" variant="danger" icon={<Lock size={16} aria-hidden="true" />} disabled={busy} onClick={() => {
                        if (!window.confirm(`Khóa tài khoản ${u.username}? Nhân viên sẽ bị đăng xuất ngay.`)) return;
                        void act(() => api("/api/users", {
                          body: { username: u.username, name: u.name, role: u.role, siteId: u.siteId, active: false },
                        }), `Đã khóa tài khoản ${u.username}.`);
                      }}>Khóa</Button>
                    ) : (
                      <Button size="sm" icon={<LockOpen size={16} aria-hidden="true" />} disabled={busy} onClick={() => {
                        void act(() => api("/api/users", {
                          body: { username: u.username, name: u.name, role: u.role, siteId: u.siteId, active: true },
                        }), `Đã mở khóa tài khoản ${u.username}.`);
                      }}>Mở khóa</Button>
                    )}
                    <Button size="sm" disabled={busy} onClick={() => {
                      if (!window.confirm(`Đặt lại mật khẩu cho ${u.username}? Mật khẩu cũ và các phiên đăng nhập sẽ hết hiệu lực.`)) return;
                      void act(() => api("/api/users", { body: { action: "reset_password", username: u.username } }),
                        `Đã đặt lại mật khẩu cho ${u.username}.`, u.username);
                    }}>Đặt lại mật khẩu</Button>
                    <Button size="sm" disabled={busy} onClick={() => {
                      if (!window.confirm(`Đặt lại xác thực hai lớp cho ${u.username}? Nhân viên phải đăng nhập và cài đặt lại.`)) return;
                      void act(() => api("/api/users", { body: { action: "reset_mfa", username: u.username } }),
                        `Đã đặt lại xác thực hai lớp cho ${u.username}.`);
                    }}>Đặt lại xác thực hai lớp</Button>
                  </div>
                </div>
                {editing === u.id && (
                  <div className="mt-3 border-t pt-3">
                    <div className="grid gap-3 md:grid-cols-2">
                      <label className="text-sm">Họ tên
                        <input className="mt-1 w-full rounded-lg border p-2" value={editForm.name}
                          onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
                      </label>
                      {scopeFields(
                        { username: u.username, ...editForm },
                        (v) => setEditForm({ name: v.name, roleId: v.roleId, siteId: v.siteId, counterId: v.counterId, laneId: v.laneId }),
                        "edit",
                      )}
                    </div>
                    <p className="muted mt-2 text-sm">Lưu thay đổi sẽ thay vai trò/phạm vi chính và đăng xuất tài khoản này khỏi các phiên cũ.</p>
                    <div className="mt-2 flex gap-2">
                      <Button variant="primary" disabled={busy || !editForm.roleId} onClick={async () => {
                        const okk = await act(() => api("/api/users", {
                          body: {
                            username: u.username, name: editForm.name.trim() || u.name, roleId: editForm.roleId,
                            siteId: editForm.siteId || null, counterId: editForm.counterId || null,
                            laneId: editForm.laneId || null, active: u.active,
                          },
                        }), `Đã cập nhật vai trò/phạm vi cho ${u.username}.`);
                        if (okk) setEditing(null);
                      }}>Lưu thay đổi</Button>
                      <Button disabled={busy} onClick={() => setEditing(null)}>Hủy</Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
    </AppShell>
  );
}
