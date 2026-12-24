"use client";

import { AppShell, money } from "@/components/app-shell";
import { api, Button, DataTable, Notice, PageHeader, StatusBadge } from "@/components/ui";
import { Receipt } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";

const CHANNEL: Record<string, string> = {
  pos: "Quầy POS",
  kiosk: "Kiosk",
  web: "Website",
  agent: "Đại lý",
};

export default function OrdersPage() {
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const d = await api<{ items: Record<string, unknown>[] }>("/api/orders");
    setItems(d.items || []);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(id: string, action: "pay" | "cancel") {
    if (
      action === "cancel" &&
      !window.confirm("Hủy đơn này? Vé đã phát hành bị vô hiệu; tiền đã thu được ghi nhận hoàn và đẩy chứng từ hoàn sang MISA.")
    )
      return;
    setBusy(id + action);
    const r = await api<{ refund?: { amount: number } | null }>(`/api/orders/${id}/${action}`, {
      body: action === "pay" ? { method: "cash" } : {},
    });
    setBusy(null);
    const done =
      action === "pay" ? "Đã thu tiền" : r.refund ? `Đã hủy đơn, ghi nhận hoàn ${money(r.refund.amount)}` : "Đã hủy đơn";
    setMsg(r.ok === false ? { kind: "error", text: r.error || "Thao tác thất bại" } : { kind: "success", text: done });
    await load();
  }

  return (
    <AppShell>
      <PageHeader title="Đơn hàng" icon={<Receipt size={26} aria-hidden="true" />} />
      {msg ? (
        <div className="mb-3">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      ) : null}
      <DataTable
        label="Danh sách đơn hàng"
        isEmpty={items.length === 0}
        head={
          <>
            <th scope="col">Mã</th>
            <th scope="col">Kênh</th>
            <th scope="col">Trạng thái</th>
            <th scope="col" className="num">
              Tổng
            </th>
            <th scope="col" className="num">
              Vé
            </th>
            <th scope="col">Thao tác</th>
          </>
        }
      >
        {items.map((o) => {
          const id = String(o.id);
          return (
            <tr key={id}>
              <td className="mono">{String(o.code)}</td>
              <td>{CHANNEL[String(o.channel)] ?? String(o.channel)}</td>
              <td>
                <StatusBadge value={o.status} />
              </td>
              <td className="num">{money(Number(o.total))}</td>
              <td className="num">{Array.isArray(o.tickets) ? (o.tickets as unknown[]).length : 0}</td>
              <td>
                <div className="flex gap-2">
                  {o.status === "pending_payment" ? (
                    <Button size="sm" variant="primary" loading={busy === id + "pay"} onClick={() => run(id, "pay")}>
                      Thu tiền
                    </Button>
                  ) : null}
                  {o.status === "issued" ? (
                    <Button size="sm" variant="danger" loading={busy === id + "cancel"} onClick={() => run(id, "cancel")}>
                      Hủy đơn
                    </Button>
                  ) : null}
                </div>
              </td>
            </tr>
          );
        })}
      </DataTable>
    </AppShell>
  );
}
