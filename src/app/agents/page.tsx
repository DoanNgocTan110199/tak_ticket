"use client";

import { AppShell, money } from "@/components/app-shell";
import { api, Button, DataTable, FormCard, FormSection, Notice, PageHeader, SelectField, StatusBadge, TextField } from "@/components/ui";
import { FloppyDisk, Handshake, Plus, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";

const EMPTY = { code: "", name: "", status: "approved", creditLimit: "5000000", discountPercent: "10" };

export default function AgentsPage() {
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const d = await api<{ items: Record<string, unknown>[] }>("/api/agents");
    setItems(d.items || []);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm({ ...form, [k]: e.target.value });

  return (
    <AppShell>
      <PageHeader
        title="Đại lý & công nợ"
        icon={<Handshake size={26} aria-hidden="true" />}
        actions={
          !open ? (
            <Button variant="primary" icon={<Plus size={18} aria-hidden="true" />} onClick={() => setOpen(true)}>
              Thêm đại lý
            </Button>
          ) : null
        }
      />
      {open ? (
        <FormCard
          title="Thêm / cập nhật đại lý"
          description="Mã đại lý đã tồn tại sẽ được cập nhật."
          icon={<Handshake size={20} aria-hidden="true" />}
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            const r = await api("/api/agents", {
              body: { ...form, creditLimit: Number(form.creditLimit), discountPercent: Number(form.discountPercent) },
            });
            setSaving(false);
            if (r.ok === false) {
              setMsg({ kind: "error", text: r.error || "Không lưu được" });
              return;
            }
            setMsg({ kind: "success", text: "Đã lưu đại lý" });
            setForm(EMPTY);
            setOpen(false);
            await load();
          }}
          actions={
            <>
              <Button type="button" icon={<X size={18} aria-hidden="true" />} onClick={() => setOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" variant="primary" loading={saving} icon={<FloppyDisk size={18} aria-hidden="true" />}>
                Lưu đại lý
              </Button>
            </>
          }
        >
          <FormSection title="Thông tin đại lý">
            <TextField label="Mã đại lý" value={form.code} onChange={set("code")} required placeholder="DL01" />
            <TextField label="Tên đại lý" value={form.name} onChange={set("name")} required />
            <SelectField label="Trạng thái" value={form.status} onChange={set("status")}>
              <option value="pending">Chờ duyệt</option>
              <option value="approved">Đã duyệt</option>
              <option value="suspended">Tạm khóa</option>
            </SelectField>
          </FormSection>
          <FormSection title="Công nợ và chiết khấu">
            <TextField label="Hạn mức công nợ" inputMode="numeric" suffix="đ" value={form.creditLimit} onChange={set("creditLimit")} />
            <TextField label="Chiết khấu" inputMode="decimal" suffix="%" value={form.discountPercent} onChange={set("discountPercent")} />
          </FormSection>
        </FormCard>
      ) : null}
      {msg ? (
        <div className="mb-3">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      ) : null}
      <DataTable
        label="Danh sách đại lý"
        isEmpty={items.length === 0}
        head={
          <>
            <th scope="col">Mã</th>
            <th scope="col">Tên</th>
            <th scope="col">Trạng thái</th>
            <th scope="col" className="num">
              Hạn mức
            </th>
            <th scope="col" className="num">
              Đã dùng
            </th>
          </>
        }
      >
        {items.map((a) => (
          <tr key={String(a.id)}>
            <td className="mono">{String(a.code)}</td>
            <td>{String(a.name)}</td>
            <td>
              <StatusBadge value={a.status} />
            </td>
            <td className="num">{money(Number(a.creditLimit))}</td>
            <td className="num">{money(Number(a.creditUsed))}</td>
          </tr>
        ))}
      </DataTable>
    </AppShell>
  );
}
