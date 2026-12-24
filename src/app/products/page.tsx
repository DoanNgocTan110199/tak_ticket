"use client";

import { AppShell, money } from "@/components/app-shell";
import { api, Button, DataTable, FormCard, FormSection, Notice, PageHeader, SelectField, TextField } from "@/components/ui";
import { FloppyDisk, Package, PencilSimple, Plus, Trash, X } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";

const KIND: Record<string, string> = {
  single: "Vé lẻ",
  multi: "Nhiều lượt",
  pass: "Thẻ/Pass",
  combo: "Combo",
};

const EMPTY = { code: "", name: "", kind: "single", price: "100000", maxUses: "1", validDays: "1", capacityPerSlot: "100", active: "true" };

export default function ProductsPage() {
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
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

  function startNew() {
    setEditing(null);
    setForm(EMPTY);
    setMsg(null);
    setOpen(true);
  }

  function startEdit(p: Record<string, unknown>) {
    setEditing(String(p.id));
    setForm({
      code: String(p.code ?? ""),
      name: String(p.name ?? ""),
      kind: String(p.kind ?? "single"),
      price: String(p.price ?? 0),
      maxUses: String(p.maxUses ?? 1),
      validDays: String(p.validDays ?? 1),
      capacityPerSlot: String(p.capacityPerSlot ?? 0),
      active: p.active === false ? "false" : "true",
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

  async function remove(p: Record<string, unknown>) {
    if (!window.confirm(`Xóa sản phẩm "${String(p.name)}" (${String(p.code)})?`)) return;
    const r = await api<{ deactivated?: boolean; message?: string }>(`/api/products?id=${encodeURIComponent(String(p.id))}`, { method: "DELETE" });
    if (r.ok === false || r.error) {
      setMsg({ kind: "error", text: r.error || "Không xóa được" });
    } else {
      setMsg({ kind: "success", text: r.deactivated ? r.message || "Đã chuyển sang Ngừng bán" : "Đã xóa sản phẩm" });
    }
    if (editing === String(p.id)) cancel();
    await load();
  }

  return (
    <AppShell>
      <PageHeader
        title="Sản phẩm vé"
        icon={<Package size={26} aria-hidden="true" />}
        actions={
          !open ? (
            <Button variant="primary" icon={<Plus size={18} aria-hidden="true" />} onClick={startNew}>
              Thêm sản phẩm
            </Button>
          ) : null
        }
      />
      {open ? (
        <FormCard
          title={editing ? `Sửa sản phẩm: ${form.code}` : "Thêm sản phẩm vé"}
          description={editing ? "Mã sản phẩm không thể thay đổi." : "Mã sản phẩm đã tồn tại sẽ được cập nhật thay vì tạo mới."}
          icon={editing ? <PencilSimple size={20} aria-hidden="true" /> : <Package size={20} aria-hidden="true" />}
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            const r = await api("/api/products", {
              body: {
                ...form,
                active: form.active !== "false",
                price: Number(form.price),
                maxUses: Number(form.maxUses),
                validDays: Number(form.validDays),
                capacityPerSlot: Number(form.capacityPerSlot),
              },
            });
            setSaving(false);
            if (r.ok === false) {
              setMsg({ kind: "error", text: r.error || "Không lưu được" });
              return;
            }
            setMsg({ kind: "success", text: editing ? "Đã cập nhật sản phẩm" : "Đã lưu sản phẩm" });
            cancel();
            await load();
          }}
          actions={
            <>
              <Button type="button" icon={<X size={18} aria-hidden="true" />} onClick={cancel}>
                Hủy
              </Button>
              <Button type="submit" variant="primary" loading={saving} icon={<FloppyDisk size={18} aria-hidden="true" />}>
                {editing ? "Cập nhật" : "Lưu sản phẩm"}
              </Button>
            </>
          }
        >
          <FormSection title="Thông tin sản phẩm">
            <TextField
              label="Mã sản phẩm"
              value={form.code}
              onChange={set("code")}
              required
              readOnly={editing !== null}
              placeholder="DAY"
              hint="Ví dụ: DAY, MULTI3"
            />
            <TextField label="Tên hiển thị" value={form.name} onChange={set("name")} required placeholder="Vé ngày người lớn" />
            <SelectField label="Loại vé" value={form.kind} onChange={set("kind")}>
              {Object.entries(KIND).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </SelectField>
            <SelectField label="Trạng thái" value={form.active} onChange={set("active")}>
              <option value="true">Đang bán</option>
              <option value="false">Ngừng bán</option>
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
            <th scope="col">Trạng thái</th>
            <th scope="col" className="num">
              Giá
            </th>
            <th scope="col" className="num">
              Lượt
            </th>
            <th scope="col" className="num">
              Tồn/khung giờ
            </th>
            <th scope="col">Thao tác</th>
          </>
        }
      >
        {items.map((p) => (
          <tr key={String(p.id)}>
            <td className="mono">{String(p.code)}</td>
            <td>{String(p.name)}</td>
            <td>{KIND[String(p.kind)] ?? String(p.kind)}</td>
            <td>
              <span className={`badge ${p.active === false ? "badge-neutral" : "badge-success"}`}>{p.active === false ? "Ngừng bán" : "Đang bán"}</span>
            </td>
            <td className="num">{money(Number(p.price))}</td>
            <td className="num">{String(p.maxUses)}</td>
            <td className="num">{String(p.capacityPerSlot)}</td>
            <td>
              <div className="flex gap-2">
                <Button size="sm" icon={<PencilSimple size={14} aria-hidden="true" />} aria-label={`Sửa ${String(p.name)}`} onClick={() => startEdit(p)}>
                  Sửa
                </Button>
                <Button size="sm" variant="danger" icon={<Trash size={14} aria-hidden="true" />} aria-label={`Xóa ${String(p.name)}`} onClick={() => remove(p)}>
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
