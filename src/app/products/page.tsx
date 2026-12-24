"use client";

import { AppShell, money } from "@/components/app-shell";
import { api, Button, DataTable, FormCard, FormSection, Notice, PageHeader, SelectField, TextField } from "@/components/ui";
import { FloppyDisk, Package, Plus, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";

const KIND: Record<string, string> = {
  single: "Vé lẻ",
  multi: "Nhiều lượt",
  pass: "Thẻ/Pass",
  combo: "Combo",
};

const EMPTY = { code: "", name: "", kind: "single", price: "100000", maxUses: "1", validDays: "1", capacityPerSlot: "100" };

export default function ProductsPage() {
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const d = await api<{ items: Record<string, unknown>[] }>("/api/products");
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
        title="Sản phẩm vé"
        icon={<Package size={26} aria-hidden="true" />}
        actions={
          !open ? (
            <Button variant="primary" icon={<Plus size={18} aria-hidden="true" />} onClick={() => setOpen(true)}>
              Thêm sản phẩm
            </Button>
          ) : null
        }
      />
      {open ? (
        <FormCard
          title="Thêm sản phẩm vé"
          description="Mã sản phẩm đã tồn tại sẽ được cập nhật thay vì tạo mới."
          icon={<Package size={20} aria-hidden="true" />}
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            const r = await api("/api/products", {
              body: { ...form, price: Number(form.price), maxUses: Number(form.maxUses), validDays: Number(form.validDays), capacityPerSlot: Number(form.capacityPerSlot) },
            });
            setSaving(false);
            if (r.ok === false) {
              setMsg({ kind: "error", text: r.error || "Không lưu được" });
              return;
            }
            setMsg({ kind: "success", text: "Đã lưu sản phẩm" });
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
                Lưu sản phẩm
              </Button>
            </>
          }
        >
          <FormSection title="Thông tin sản phẩm">
            <TextField label="Mã sản phẩm" value={form.code} onChange={set("code")} required placeholder="DAY" hint="Ví dụ: DAY, MULTI3" />
            <TextField label="Tên hiển thị" value={form.name} onChange={set("name")} required placeholder="Vé ngày người lớn" />
            <SelectField label="Loại vé" value={form.kind} onChange={set("kind")}>
              {Object.entries(KIND).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </SelectField>
          </FormSection>
          <FormSection title="Giá và điều kiện sử dụng">
            <TextField label="Giá bán" inputMode="numeric" suffix="đ" value={form.price} onChange={set("price")} required />
            <TextField label="Số lượt dùng" inputMode="numeric" suffix="lượt" value={form.maxUses} onChange={set("maxUses")} hint="Số lần được quét qua cổng" />
            <TextField label="Hạn dùng" inputMode="numeric" suffix="ngày" value={form.validDays} onChange={set("validDays")} hint="Tính từ ngày sử dụng" />
            <TextField label="Tồn mỗi khung giờ" inputMode="numeric" suffix="vé" value={form.capacityPerSlot} onChange={set("capacityPerSlot")} />
          </FormSection>
        </FormCard>
      ) : null}
      {msg ? (
        <div className="mb-3">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      ) : null}
      <DataTable
        label="Danh sách sản phẩm vé"
        isEmpty={items.length === 0}
        head={
          <>
            <th scope="col">Mã</th>
            <th scope="col">Tên</th>
            <th scope="col">Loại</th>
            <th scope="col" className="num">
              Giá
            </th>
            <th scope="col" className="num">
              Lượt
            </th>
            <th scope="col" className="num">
              Tồn/khung giờ
            </th>
          </>
        }
      >
        {items.map((p) => (
          <tr key={String(p.id)}>
            <td className="mono">{String(p.code)}</td>
            <td>{String(p.name)}</td>
            <td>{KIND[String(p.kind)] ?? String(p.kind)}</td>
            <td className="num">{money(Number(p.price))}</td>
            <td className="num">{String(p.maxUses)}</td>
            <td className="num">{String(p.capacityPerSlot)}</td>
          </tr>
        ))}
      </DataTable>
    </AppShell>
  );
}
