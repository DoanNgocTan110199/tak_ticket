"use client";

import { AppShell } from "@/components/app-shell";
import { api, Button, DataTable, Notice, PageHeader, TextField } from "@/components/ui";
import { ArrowsClockwise, EnvelopeSimple, Gear, Plus } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";

type Row = Record<string, unknown>;
const ROLE_LABEL: Record<string, string> = {
  admin: "Quản trị",
  cashier: "Thu ngân",
  operator: "Vận hành",
  tech: "Kỹ thuật",
  agent: "Đại lý",
  customer: "Khách",
};

export default function SettingsPage() {
  const [sites, setSites] = useState<Row[]>([]);
  const [users, setUsers] = useState<Row[]>([]);
  const [audit, setAudit] = useState<Row[]>([]);
  const [vouchers, setVouchers] = useState<Row[]>([]);
  const [notifyTo, setNotifyTo] = useState("demo@local");
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [voucherCode, setVoucherCode] = useState("");
  const [voucherValue, setVoucherValue] = useState("10");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, u, a, v] = await Promise.all([
      api<{ items: Row[] }>("/api/sites"),
      api<{ items: Row[] }>("/api/users"),
      api<{ items: Row[] }>("/api/audit"),
      api<{ items: Row[] }>("/api/vouchers"),
    ]);
    setSites(s.items || []);
    setUsers(u.items || []);
    setAudit(a.items || []);
    setVouchers(v.items || []);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(key: string, fn: () => Promise<{ ok?: boolean; error?: string }>, okText: string) {
    setBusy(key);
    const r = await fn();
    setBusy(null);
    setMsg(r.ok === false || r.error ? { kind: "error", text: r.error || "Thao tác thất bại" } : { kind: "success", text: okText });
  }

  return (
    <AppShell>
      <PageHeader title="Cài đặt" icon={<Gear size={26} aria-hidden="true" />} subtitle="Địa điểm, người dùng, voucher, thông báo, offline và nhật ký thao tác" />
      {msg ? (
        <div className="mb-3">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      ) : null}
      <div className="grid md:grid-cols-2 gap-3">
        <section className="card" aria-labelledby="st-sites">
          <h2 id="st-sites" className="card-title">
            Địa điểm
          </h2>
          <ul className="flex flex-col gap-1">
            {sites.map((s) => (
              <li key={String(s.id)}>{String(s.name)}</li>
            ))}
            {sites.length === 0 ? <li className="muted">Chưa có địa điểm</li> : null}
          </ul>
        </section>

        <section className="card" aria-labelledby="st-users">
          <h2 id="st-users" className="card-title">
            Người dùng
          </h2>
          <ul className="flex flex-col gap-1">
            {users.map((u) => (
              <li key={String(u.id)} className="flex justify-between">
                <span>{String(u.username)}</span>
                <span className="muted">{ROLE_LABEL[String(u.role)] ?? String(u.role)}</span>
              </li>
            ))}
            {users.length === 0 ? <li className="muted">Không có quyền xem hoặc chưa có dữ liệu</li> : null}
          </ul>
        </section>

        <section className="card" aria-labelledby="st-voucher">
          <h2 id="st-voucher" className="card-title">
            Voucher
          </h2>
          <ul className="flex flex-col gap-1 mb-3">
            {vouchers.map((v) => (
              <li key={String(v.id)} className="flex justify-between">
                <span className="mono font-semibold">{String(v.code)}</span>
                <span className="muted">
                  {String(v.discountType) === "percent" ? `${String(v.discountValue)}%` : `${String(v.discountValue)} đ`}
                </span>
              </li>
            ))}
          </ul>
          <form
            className="grid grid-cols-[1fr_120px] gap-3 items-start"
            onSubmit={async (e) => {
              e.preventDefault();
              await run(
                "voucher",
                () => api("/api/vouchers", { body: { code: voucherCode, discountType: "percent", discountValue: Number(voucherValue || 10) } }),
                "Đã thêm voucher",
              );
              setVoucherCode("");
              await load();
            }}
          >
            <TextField label="Mã voucher" placeholder="WELCOME10" value={voucherCode} onChange={(e) => setVoucherCode(e.target.value)} required />
            <TextField label="Mức giảm" inputMode="numeric" suffix="%" value={voucherValue} onChange={(e) => setVoucherValue(e.target.value)} />
            <Button type="submit" variant="primary" className="col-span-2" loading={busy === "voucher"} icon={<Plus size={18} aria-hidden="true" />}>
              Thêm
            </Button>
          </form>
        </section>

        <section className="card" aria-labelledby="st-notify">
          <h2 id="st-notify" className="card-title">
            Thông báo & offline
          </h2>
          <div className="form-grid">
            <TextField label="Gửi thử tới" value={notifyTo} onChange={(e) => setNotifyTo(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Button
                loading={busy === "mail"}
                icon={<EnvelopeSimple size={18} aria-hidden="true" />}
                onClick={() =>
                  run("mail", () => api("/api/notify/test", { body: { to: notifyTo, channel: "email", body: "Hello TAK Ticket" } }), "Đã ghi log email thử")
                }
              >
                Gửi thử email (log)
              </Button>
              <Button
                loading={busy === "sync"}
                icon={<ArrowsClockwise size={18} aria-hidden="true" />}
                onClick={() => run("sync", () => api("/api/offline/sync", { body: {} }), "Đã đồng bộ hàng đợi offline")}
              >
                Đồng bộ hàng đợi offline
              </Button>
            </div>
          </div>
        </section>
      </div>

      <h2 className="mt-5 mb-2">Nhật ký thao tác (audit)</h2>
      <DataTable
        label="Nhật ký thao tác"
        isEmpty={audit.length === 0}
        head={
          <>
            <th scope="col">Lúc</th>
            <th scope="col">Người dùng</th>
            <th scope="col">Hành động</th>
            <th scope="col">Đối tượng</th>
          </>
        }
      >
        {audit.map((a) => (
          <tr key={String(a.id)}>
            <td>{new Date(String(a.at)).toLocaleString("vi-VN")}</td>
            <td>{String((a.user as { username?: string } | undefined)?.username || "")}</td>
            <td className="mono">{String(a.action)}</td>
            <td>
              {String(a.entity)} <span className="mono muted">{String(a.entityId || "")}</span>
            </td>
          </tr>
        ))}
      </DataTable>
    </AppShell>
  );
}
