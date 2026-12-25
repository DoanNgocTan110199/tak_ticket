"use client";

import { AppShell } from "@/components/app-shell";
import { api, Button, Notice, PageHeader, StatusBadge } from "@/components/ui";
import { useCallback, useEffect, useMemo, useState } from "react";

type Assignment = { id: string; userId: string; username: string; userName: string; active: boolean; siteId: string | null; counterId: string | null; laneId: string | null };
type Role = { id: string; code: string; name: string; isSystem: boolean; permissions: string[]; assignments: Assignment[] };
type CatalogItem = { key: string; description: string };
type UserRow = { id: string; username: string; name: string; role: string; active: boolean };
type ScopeOption = { id: string; name: string; siteId?: string };

const MODULE_LABEL: Record<string, string> = {
  ticket: "Vé", order: "Đơn hàng", payment: "Thanh toán", bank: "Ngân hàng",
  product: "Sản phẩm", voucher: "Voucher", agent: "Đại lý", customer: "Khách hàng",
  gate: "Cổng soát vé", device: "Thiết bị", offline: "Đồng bộ offline",
  report: "Báo cáo", settings: "Cài đặt", site: "Địa điểm", user: "Tài khoản",
  role: "Phân quyền", audit: "Kiểm toán", integration: "Tích hợp", shift: "Ca thu ngân",
  approval: "Duyệt 2 bước", counter: "Quầy", station: "Trạm cổng",
};

export default function RolesPage() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [sites, setSites] = useState<ScopeOption[]>([]);
  const [counters, setCounters] = useState<ScopeOption[]>([]);
  const [lanes, setLanes] = useState<ScopeOption[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftPerms, setDraftPerms] = useState<string[]>([]);
  const [newName, setNewName] = useState("");
  const [assignUser, setAssignUser] = useState("");
  const [assignSite, setAssignSite] = useState("");
  const [assignCounter, setAssignCounter] = useState("");
  const [assignLane, setAssignLane] = useState("");
  const [effective, setEffective] = useState<{ username: string; permissions: string[] } | null>(null);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const d = await api<{ items: Role[]; catalog: CatalogItem[]; users: UserRow[]; sites: ScopeOption[]; counters: ScopeOption[]; lanes: ScopeOption[] }>("/api/roles");
    if (d.error) { setMsg({ kind: "error", text: d.error }); setLoaded(true); return; }
    setRoles(d.items || []); setCatalog(d.catalog || []); setUsers(d.users || []);
    setSites(d.sites || []); setCounters(d.counters || []); setLanes(d.lanes || []);
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const selected = roles.find((r) => r.id === selectedId) ?? null;
  const grouped = useMemo(() => {
    const g = new Map<string, CatalogItem[]>();
    for (const c of catalog) {
      const mod = c.key.split(".")[0];
      g.set(mod, [...(g.get(mod) ?? []), c]);
    }
    return [...g.entries()];
  }, [catalog]);
  const siteName = (id: string | null) => (id ? sites.find((s) => s.id === id)?.name ?? "Địa điểm" : "Toàn hệ thống");
  const counterName = (id: string | null) => (id ? counters.find((c) => c.id === id)?.name ?? "Quầy" : null);
  const laneName = (id: string | null) => (id ? lanes.find((l) => l.id === id)?.name ?? "Làn" : null);

  function pick(role: Role) {
    setSelectedId(role.id); setDraftName(role.name); setDraftPerms(role.permissions); setEffective(null);
  }

  async function act(fn: () => Promise<{ error?: string }>, success: string) {
    setBusy(true); setMsg(null);
    const d = await fn();
    setBusy(false);
    if (d.error) { setMsg({ kind: "error", text: d.error }); return false; }
    setMsg({ kind: "success", text: success });
    await load();
    return true;
  }

  return (
    <AppShell>
      <PageHeader title="Phân quyền" subtitle="Role hệ thống và role tùy biến, gán kèm phạm vi địa điểm/quầy/làn. Thay đổi quyền thu hồi phiên của tài khoản liên quan." />
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {!loaded ? <p className="muted">Đang tải…</p> : roles.length === 0 ? (msg?.kind === "error" ? null :
        <Notice kind="error">Chưa có role nào. Chạy npm run db:rbac trên máy chủ để đồng bộ catalog và role hệ thống.</Notice>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <section aria-label="Danh sách role">
            {roles.map((r) => (
              <button key={r.id} type="button" onClick={() => pick(r)}
                className={`mb-2 block w-full rounded-xl border p-3 text-left ${r.id === selectedId ? "border-emerald-600" : ""}`}>
                <span className="flex items-center justify-between gap-2">
                  <strong className="break-words">{r.name}</strong>
                  <StatusBadge value={r.isSystem ? "system" : "custom"} label={r.isSystem ? "Hệ thống" : "Tùy biến"} />
                </span>
                <span className="muted block text-sm">{r.permissions.length} quyền · {r.assignments.length} tài khoản</span>
              </button>
            ))}
            <div className="mt-4 rounded-xl border p-3">
              <label className="block text-sm font-semibold" htmlFor="new-role">Tạo role tùy biến</label>
              <input id="new-role" className="mt-2 w-full rounded-lg border p-2" value={newName}
                onChange={(e) => setNewName(e.target.value)} placeholder="Ví dụ: Thu ngân cuối tuần" maxLength={80} />
              <Button disabled={busy || !newName.trim()} onClick={() => void act(async () => {
                const d = await api<{ item?: Role }>("/api/roles", { method: "POST", body: { name: newName.trim(), permissions: [] } });
                if (!d.error) setNewName("");
                return d;
              }, "Đã tạo role, chọn role để tích quyền.")}>Tạo role</Button>
            </div>
          </section>

          <section aria-label="Chi tiết role">
            {!selected ? <p className="muted">Chọn một role bên trái để xem và sửa quyền, gán tài khoản.</p> : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <input aria-label="Tên role" className="rounded-lg border p-2 font-semibold" value={draftName}
                    onChange={(e) => setDraftName(e.target.value)} maxLength={80} />
                  <StatusBadge value={selected.isSystem ? "system" : "custom"} label={selected.isSystem ? "Role hệ thống" : "Role tùy biến"} />
                </div>
                {selected.isSystem && (
                  <Notice kind="error">Role hệ thống: quyền sửa tại đây sẽ bị đồng bộ lại theo catalog khi chạy db:rbac. Muốn quyền riêng bền vững, tạo role tùy biến.</Notice>
                )}
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {grouped.map(([mod, items]) => (
                    <fieldset key={mod} className="rounded-xl border p-3">
                      <legend className="px-1 font-semibold">{MODULE_LABEL[mod] ?? mod}</legend>
                      {items.map((c) => (
                        <label key={c.key} className="flex items-start gap-2 py-1 text-sm">
                          <input type="checkbox" className="mt-1" checked={draftPerms.includes(c.key)}
                            onChange={(e) => setDraftPerms((p) => e.target.checked ? [...p, c.key] : p.filter((x) => x !== c.key))} />
                          <span>{c.description}</span>
                        </label>
                      ))}
                    </fieldset>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button disabled={busy} onClick={() => void act(
                    () => api(`/api/roles/${selected.id}`, { method: "PATCH", body: { name: draftName, permissions: draftPerms, confirmSystem: selected.isSystem } }),
                    "Đã lưu quyền. Tài khoản thuộc role cần đăng nhập lại.",
                  )}>Lưu quyền</Button>
                  {!selected.isSystem && (
                    <Button disabled={busy} onClick={() => void act(async () => {
                      const d = await api(`/api/roles/${selected.id}`, { method: "DELETE" });
                      if (!d.error) setSelectedId(null);
                      return d;
                    }, "Đã xóa role tùy biến.")}>Xóa role</Button>
                  )}
                </div>

                <h2 className="mt-6 text-lg font-bold">Tài khoản thuộc role</h2>
                {selected.assignments.length === 0 ? <p className="muted">Chưa gán tài khoản nào.</p> : (
                  <ul className="mt-2 space-y-2">
                    {selected.assignments.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
                        <span className="break-words">
                          <strong>{a.userName}</strong> ({a.username}){a.active ? "" : " · đã khóa"}
                          <span className="muted block text-sm">
                            {siteName(a.siteId)}{counterName(a.counterId) ? ` · ${counterName(a.counterId)}` : ""}{laneName(a.laneId) ? ` · ${laneName(a.laneId)}` : ""}
                          </span>
                        </span>
                        <span className="flex gap-2">
                          <Button disabled={busy} onClick={async () => {
                            const d = await api<{ permissions: string[] }>(`/api/roles/users/${a.userId}`);
                            if (d.error) setMsg({ kind: "error", text: d.error });
                            else setEffective({ username: a.username, permissions: d.permissions || [] });
                          }}>Quyền hiệu lực</Button>
                          <Button disabled={busy} onClick={() => void act(
                            () => api("/api/roles/assign", { method: "DELETE", body: { assignmentId: a.id } }),
                            "Đã thu hồi role, tài khoản cần đăng nhập lại.",
                          )}>Thu hồi</Button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {effective && (
                  <div className="mt-3 rounded-xl border p-3">
                    <strong>Quyền hiệu lực của {effective.username}</strong>
                    {effective.permissions.length === 0 ? <p className="muted">Không có quyền nào.</p> : (
                      <p className="mt-1 break-words text-sm">
                        {effective.permissions.map((k) => catalog.find((c) => c.key === k)?.description ?? k).join(" · ")}
                      </p>
                    )}
                  </div>
                )}

                <h2 className="mt-6 text-lg font-bold">Gán tài khoản vào role</h2>
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  <label className="text-sm">Tài khoản
                    <select className="mt-1 w-full rounded-lg border p-2" value={assignUser} onChange={(e) => setAssignUser(e.target.value)}>
                      <option value="">— Chọn tài khoản —</option>
                      {users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.username}){u.active ? "" : " · đã khóa"}</option>)}
                    </select>
                  </label>
                  <label className="text-sm">Phạm vi địa điểm
                    <select className="mt-1 w-full rounded-lg border p-2" value={assignSite} onChange={(e) => { setAssignSite(e.target.value); setAssignCounter(""); }}>
                      <option value="">Toàn hệ thống</option>
                      {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                  <label className="text-sm">Quầy (không bắt buộc)
                    <select className="mt-1 w-full rounded-lg border p-2" value={assignCounter} onChange={(e) => setAssignCounter(e.target.value)}>
                      <option value="">Mọi quầy</option>
                      {counters.filter((c) => !assignSite || c.siteId === assignSite).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </label>
                  <label className="text-sm">Làn cổng (không bắt buộc)
                    <select className="mt-1 w-full rounded-lg border p-2" value={assignLane} onChange={(e) => setAssignLane(e.target.value)}>
                      <option value="">Mọi làn</option>
                      {lanes.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                  </label>
                </div>
                <div className="mt-3">
                  <Button disabled={busy || !assignUser} onClick={() => void act(
                    () => api("/api/roles/assign", { method: "POST", body: { userId: assignUser, roleId: selected.id, siteId: assignSite || null, counterId: assignCounter || null, laneId: assignLane || null } }),
                    "Đã gán role kèm phạm vi, tài khoản cần đăng nhập lại.",
                  )}>Gán role</Button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
