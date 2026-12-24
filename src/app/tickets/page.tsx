"use client";

import { AppShell } from "@/components/app-shell";
import { api, Button, DataTable, Notice, PageHeader, QrImage, SelectField, StatusBadge, TextField } from "@/components/ui";
import { MagnifyingGlass, Ticket } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";

export default function TicketsPage() {
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [q, setQ] = useState("");
  const [qr, setQr] = useState<{ code: string; src: string } | null>(null);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [exProduct, setExProduct] = useState("");
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const d = await api<{ items: Record<string, unknown>[] }>("/api/tickets?q=" + encodeURIComponent(q));
    setItems(d.items || []);
  }, [q]);

  useEffect(() => {
    void load();
    api<{ items: { id: string; name: string }[] }>("/api/products").then((d) => setProducts(d.items || []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(code: string, kind: "refund" | "exchange") {
    const reason = window.prompt(kind === "refund" ? `Lý do hoàn vé ${code}` : `Lý do đổi vé ${code}`);
    if (!reason || reason.trim().length < 3) {
      setMsg({ kind: "error", text: "Cần ghi lý do hoàn/đổi vé (tối thiểu 3 ký tự)" });
      return;
    }
    setBusy(code + kind);
    const r = await api<{ approvalRequired?: boolean; message?: string }>(`/api/tickets/${code}/${kind}`, {
      body: kind === "exchange" ? { newProductId: exProduct, reason: reason.trim() } : { reason: reason.trim() },
    });
    setBusy(null);
    setMsg(
      r.ok === false
        ? { kind: "error", text: r.error || "Thao tác thất bại" }
        : r.approvalRequired
          ? { kind: "success", text: r.message || "Đã gửi đề xuất, chờ quản lý duyệt ở mục Chờ duyệt" }
          : { kind: "success", text: kind === "refund" ? `Đã hoàn vé ${code}` : `Đã đổi vé ${code}` },
    );
    await load();
  }

  return (
    <AppShell>
      <PageHeader title="Vé — tra cứu / hoàn / đổi" icon={<Ticket size={26} aria-hidden="true" />} />
      <form
        className="card mb-3 grid gap-3 lg:grid-cols-[1fr_auto_260px] items-end"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <TextField label="Mã vé" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nhập mã vé để tìm" />
        <Button type="submit" icon={<MagnifyingGlass size={18} aria-hidden="true" />}>
          Tìm
        </Button>
        <SelectField label="Sản phẩm dùng để đổi vé" value={exProduct} onChange={(e) => setExProduct(e.target.value)}>
          <option value="">Chọn sản phẩm…</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectField>
      </form>

      <div className="flex flex-col gap-3 items-start mb-3">
        {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
        {qr ? <QrImage src={qr.src} size={160} label={`Mã QR vé ${qr.code}`} /> : null}
      </div>

      <DataTable
        label="Danh sách vé"
        isEmpty={items.length === 0}
        empty="Không tìm thấy vé"
        head={
          <>
            <th scope="col">Mã vé</th>
            <th scope="col">Trạng thái</th>
            <th scope="col" className="num">
              Lượt dùng
            </th>
            <th scope="col">Thao tác</th>
          </>
        }
      >
        {items.map((t) => {
          const code = String(t.ticketCode);
          return (
            <tr key={String(t.id)}>
              <td className="mono">{code}</td>
              <td>
                <StatusBadge value={t.status} />
              </td>
              <td className="num">
                {String(t.usedCount)}/{String(t.maxUses)}
              </td>
              <td>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={async () => {
                      const d = await api<{ qr: string }>(`/api/tickets/${code}/qr`);
                      if (d.qr) setQr({ code, src: d.qr });
                    }}
                  >
                    Xem QR
                  </Button>
                  <Button size="sm" variant="danger" loading={busy === code + "refund"} onClick={() => act(code, "refund")}>
                    Hoàn
                  </Button>
                  <Button
                    size="sm"
                    disabled={!exProduct}
                    title={exProduct ? undefined : "Chọn sản phẩm đổi ở trên trước"}
                    loading={busy === code + "exchange"}
                    onClick={() => act(code, "exchange")}
                  >
                    Đổi
                  </Button>
                </div>
              </td>
            </tr>
          );
        })}
      </DataTable>
    </AppShell>
  );
}
