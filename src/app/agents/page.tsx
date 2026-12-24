"use client";

import { AppShell, money } from "@/components/app-shell";
import { api, Button, DataTable, FormCard, FormSection, Notice, PageHeader, SelectField, StatusBadge, TextField } from "@/components/ui";
import { FloppyDisk, Handshake, PencilSimple, Plus, Trash, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";

const EMPTY = { code: "", name: "", status: "approved", creditLimit: "5000000", discountPercent: "10" };

export default function AgentsPage() {
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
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

  function startNew() {
    setEditing(null);
    setForm(EMPTY);
    setMsg(null);
    setOpen(true);
  }

  function startEdit(a: Record<string, unknown>) {
    setEditing(String(a.id));
    setForm({
      code: String(a.code ?? ""),
      name: String(a.name ?? ""),
      status: String(a.status ?? "pending"),
      creditLimit: String(a.creditLimit ?? 0),
      discountPercent: String(a.discountPercent ?? 0),
    });
    setMsg(null);
    setOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancel() {
    setOpen(false);
    setEditing(null);
    setForm(EMPTY);
  }

  async function remove(a: Record<string, unknown>) {
    if (!window.confirm(`Xóa đại lý "${String(a.name)}" (${String(a.code)})?`)) return;
    const r = await api(`/api/agents?id=${encodeURIComponent(String(a.id))}`, { method: "DELETE" });
    setMsg(r.ok === false || r.error ? { kind: "error", text: r.error || "Không xóa được" } : { kind: "success", text: "Đã xóa đại lý" });
    if (editing === String(a.id)) cancel();
    await load();
  }

  return (
    <AppShell>
      <PageHeader
        title="Đại lý & công nợ"
        icon={<Handshake size={26} aria-hidden="true" />}
        actions={
          !open ? (
            <Button variant="primary" icon={<Plus size={18} aria-hidden="true" />} onClick={startNew}>
              Thêm đại lý
            </Button>
          ) : null
        }
      />
      {open ? (
        <FormCard
          title={editing ? `Sửa đại lý: ${form.code}` : "Thêm đại lý"}
          description={editing ? "Mã đại lý không thể thay đổi." : "Mã đại lý đã tồn tại sẽ được cập nhật."}
          icon={editing ? <PencilSimple size={20} aria-hidden="true" /> : <Handshake size={20} aria-hidden="true" />}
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
            setMsg({ kind: "success", text: editing ? "Đã cập nhật đại lý" : "Đã lưu đại lý" });
            cancel();
            await load();
          }}
          actions={
            <>
              <Button type="button" icon={<X size={18} aria-hidden="true" />} onClick={cancel}>
                Hủy
              </Button>
              <Button type="submit" variant="primary" loading={saving} icon={<FloppyDisk size={18} aria-hidden="true" />}>
                {editing ? "Cập nhật" : "Lưu đại lý"}
              </Button>
            </>
          }
        >
          <FormSection title="Thông tin đại lý">
            <TextField label="Mã đại lý" value={form.code} onChange={set("code")} required readOnly={editing !== null} placeholder="DL01" />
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
            <th scope="col">Thao tác</th>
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
            <td>
              <div className="flex gap-2">
                <Button size="sm" icon={<PencilSimple size={14} aria-hidden="true" />} aria-label={`Sửa ${String(a.name)}`} onClick={() => startEdit(a)}>
                  Sửa
                </Button>
                <Button size="sm" variant="danger" icon={<Trash size={14} aria-hidden="true" />} aria-label={`Xóa ${String(a.name)}`} onClick={() => remove(a)}>
                  Xóa
                </Button>
              </div>
            </td>
          </tr>
        ))}
      </DataTable>
    </AppShell>
  );
}
