"use client";

import { AppShell } from "@/components/app-shell";
import { api, Button, DataTable, FormCard, FormSection, Notice, PageHeader, TextField } from "@/components/ui";
import { FloppyDisk, MagnifyingGlass, Plus, UserPlus, Users, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";

const EMPTY = { name: "", phone: "", email: "", memberNo: "", cardCode: "" };

export default function CustomersPage() {
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [q, setQ] = useState("");
  const [form, setForm] = useState(EMPTY);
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

  return (
    <AppShell>
      <PageHeader
        title="Khách hàng / hội viên"
        icon={<Users size={26} aria-hidden="true" />}
        actions={
          !open ? (
            <Button variant="primary" icon={<Plus size={18} aria-hidden="true" />} onClick={() => setOpen(true)}>
              Thêm khách hàng
            </Button>
          ) : null
        }
      />
      {open ? (
        <FormCard
          title="Thêm khách hàng"
          icon={<UserPlus size={20} aria-hidden="true" />}
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            const r = await api("/api/customers", { body: form });
            setSaving(false);
            if (r.ok === false) {
              setMsg({ kind: "error", text: r.error || "Không lưu được" });
              return;
            }
            setMsg({ kind: "success", text: "Đã lưu khách hàng" });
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
                Lưu khách hàng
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
          </tr>
        ))}
      </DataTable>
    </AppShell>
  );
}
