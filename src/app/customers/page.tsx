"use client";

import { AppShell } from "@/components/app-shell";
import { api, Button, DataTable, FormCard, FormSection, Notice, PageHeader, TextField } from "@/components/ui";
import { FloppyDisk, MagnifyingGlass, PencilSimple, Plus, Trash, UserPlus, Users, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";

const EMPTY = { name: "", phone: "", email: "", memberNo: "", cardCode: "" };

export default function CustomersPage() {
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [q, setQ] = useState("");
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<{ id: string; code: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const d = await api<{ items: Record<string, unknown>[] }>("/api/customers?q=" + encodeURIComponent(q));
    setItems(d.items || []);
  }, [q]);
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  function startNew() {
    setEditing(null);
    setForm(EMPTY);
    setMsg(null);
    setOpen(true);
  }

  function startEdit(c: Record<string, unknown>) {
    setEditing({ id: String(c.id), code: String(c.code) });
    setForm({
      name: String(c.name ?? ""),
      phone: String(c.phone ?? ""),
      email: String(c.email ?? ""),
      memberNo: String(c.memberNo ?? ""),
      cardCode: String(c.cardCode ?? ""),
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

  async function remove(c: Record<string, unknown>) {
    if (!window.confirm(`Xóa khách hàng "${String(c.name)}" (${String(c.code)})?`)) return;
    const r = await api(`/api/customers?id=${encodeURIComponent(String(c.id))}`, { method: "DELETE" });
    setMsg(r.ok === false || r.error ? { kind: "error", text: r.error || "Không xóa được" } : { kind: "success", text: "Đã xóa khách hàng" });
    if (editing?.id === String(c.id)) cancel();
    await load();
  }

  return (
    <AppShell>
      <PageHeader
        title="Khách hàng / hội viên"
        icon={<Users size={26} aria-hidden="true" />}
        actions={
          !open ? (
            <Button variant="primary" icon={<Plus size={18} aria-hidden="true" />} onClick={startNew}>
              Thêm khách hàng
            </Button>
          ) : null
        }
      />
      {open ? (
        <FormCard
          title={editing ? `Sửa khách hàng: ${editing.code}` : "Thêm khách hàng"}
          icon={editing ? <PencilSimple size={20} aria-hidden="true" /> : <UserPlus size={20} aria-hidden="true" />}
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            const r = await api("/api/customers", { body: editing ? { ...form, code: editing.code } : form });
            setSaving(false);
            if (r.ok === false) {
              setMsg({ kind: "error", text: r.error || "Không lưu được" });
              return;
            }
            setMsg({ kind: "success", text: editing ? "Đã cập nhật khách hàng" : "Đã lưu khách hàng" });
            cancel();
            await load();
          }}
          actions={
            <>
              <Button type="button" icon={<X size={18} aria-hidden="true" />} onClick={cancel}>
                Hủy
              </Button>
              <Button type="submit" variant="primary" loading={saving} icon={<FloppyDisk size={18} aria-hidden="true" />}>
                {editing ? "Cập nhật" : "Lưu khách hàng"}
              </Button>
            </>
          }
        >
          <FormSection title="Thông tin liên hệ">
            <TextField label="Họ tên" autoComplete="off" value={form.name} onChange={set("name")} required placeholder="Nguyễn Văn A" />
            <TextField label="Số điện thoại" type="tel" value={form.phone} onChange={set("phone")} placeholder="09xx xxx xxx" />
            <TextField label="Email" type="email" value={form.email} onChange={set("email")} placeholder="ten@example.com" />
          </FormSection>
          <FormSection title="Hội viên và thẻ">
            <TextField label="Mã hội viên" value={form.memberNo} onChange={set("memberNo")} />
            <TextField label="Mã thẻ" value={form.cardCode} onChange={set("cardCode")} hint="Thẻ RFID/NFC dùng quẹt tại cổng" />
          </FormSection>
        </FormCard>
      ) : null}

      <form
        className="toolbar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <TextField className="grow" label="Tìm khách" placeholder="Tên, SĐT hoặc mã" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button type="submit" icon={<MagnifyingGlass size={18} aria-hidden="true" />}>
          Tìm
        </Button>
      </form>

      {msg ? (
        <div className="mb-3">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      ) : null}
      <DataTable
        label="Danh sách khách hàng"
        isEmpty={items.length === 0}
        head={
          <>
            <th scope="col">Mã</th>
            <th scope="col">Tên</th>
            <th scope="col">SĐT</th>
            <th scope="col">Hội viên</th>
            <th scope="col">Thẻ</th>
            <th scope="col">Thao tác</th>
          </>
        }
      >
        {items.map((c) => (
          <tr key={String(c.id)}>
            <td className="mono">{String(c.code)}</td>
            <td>{String(c.name)}</td>
            <td>{String(c.phone || "")}</td>
            <td>{String(c.memberNo || "")}</td>
            <td className="mono">{String(c.cardCode || "")}</td>
            <td>
              <div className="flex gap-2">
                <Button size="sm" icon={<PencilSimple size={14} aria-hidden="true" />} aria-label={`Sửa ${String(c.name)}`} onClick={() => startEdit(c)}>
                  Sửa
                </Button>
                <Button size="sm" variant="danger" icon={<Trash size={14} aria-hidden="true" />} aria-label={`Xóa ${String(c.name)}`} onClick={() => remove(c)}>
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
