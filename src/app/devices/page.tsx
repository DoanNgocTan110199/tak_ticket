"use client";

import { AppShell } from "@/components/app-shell";
import { api, Button, DataTable, FormCard, FormSection, Notice, PageHeader, SelectField, TextField } from "@/components/ui";
import { FloppyDisk, HardDrives, PencilSimple, Plus, Power, Trash } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useState } from "react";

type Row = Record<string, unknown>;
type Opt = { value: string; label: string };
type Lists = { sites: Row[]; gates: Row[]; lanes: Row[]; controllers: Row[]; faceboxes: Row[] };

type FieldDef = {
  key: string;
  label: string;
  /** Mục (fieldset) chứa trường này trong form. */
  section: string;
  hint?: string;
  placeholder?: string;
  suffix?: string;
  kind?: "text" | "password" | "number" | "select";
  required?: boolean;
  /** Với kind = select: danh sách lựa chọn (tĩnh hoặc lấy từ danh mục khác). */
  options?: (l: Lists) => Opt[];
};

type TabDef = {
  id: "gates" | "lanes" | "controllers" | "faceboxes";
  label: string;
  api: string;
  fields: FieldDef[];
  defaults: Record<string, string>;
};

const STATUS_OPTS: Opt[] = [
  { value: "1", label: "Hoạt động" },
  { value: "0", label: "Tắt" },
];
const INDEX_OPTS = (prefix: string): Opt[] => [0, 1, 2, 3].map((n) => ({ value: String(n), label: `${prefix} ${n}` }));
const fromRows = (rows: Row[], none?: string): Opt[] => [
  ...(none ? [{ value: "", label: none }] : []),
  ...rows.map((r) => ({ value: String(r.id), label: `${String(r.name)} (${String(r.id)})` })),
];

const TABS: TabDef[] = [
  {
    id: "gates",
    label: "Cổng",
    api: "/api/crud/gates",
    defaults: { status: "1" },
    fields: [
      { key: "id", label: "ID", section: "Nhận diện", required: true, placeholder: "gate-main", hint: "Mã duy nhất, không đổi sau khi tạo" },
      { key: "name", label: "Tên cổng", section: "Nhận diện", required: true, placeholder: "Cổng chính" },
      { key: "siteId", label: "Địa điểm", section: "Vị trí và trạng thái", kind: "select", options: (l) => fromRows(l.sites, "— Chưa gán —") },
      { key: "status", label: "Trạng thái", section: "Vị trí và trạng thái", kind: "select", options: () => STATUS_OPTS },
    ],
  },
  {
    id: "lanes",
    label: "Làn",
    api: "/api/crud/lanes",
    defaults: { laneType: "1", laneKind: "pedestrian", reader: "0", door: "0", status: "1" },
    fields: [
      { key: "id", label: "ID", section: "Nhận diện", required: true, placeholder: "lane-in", hint: "Mã duy nhất, không đổi sau khi tạo" },
      { key: "name", label: "Tên làn", section: "Nhận diện", required: true, placeholder: "Làn vào" },
      { key: "gateId", label: "Cổng", section: "Loại làn", kind: "select", options: (l) => fromRows(l.gates, "— Chưa gán —") },
      {
        key: "laneType",
        label: "Hướng làn",
        section: "Loại làn",
        kind: "select",
        options: () => [
          { value: "1", label: "Làn vào" },
          { value: "2", label: "Làn ra" },
        ],
      },
      {
        key: "laneKind",
        label: "Kiểu làn",
        section: "Loại làn",
        kind: "select",
        options: () => [
          { value: "pedestrian", label: "Người đi bộ" },
          { value: "turnstile", label: "Cổng xoay (turnstile)" },
          { value: "door", label: "Cửa" },
        ],
      },
      { key: "controllerDeviceId", label: "Controller", section: "Gán thiết bị", kind: "select", options: (l) => fromRows(l.controllers, "— Không dùng —") },
      { key: "reader", label: "Đầu đọc / relay", section: "Gán thiết bị", kind: "select", hint: "Chỉ số dùng để gửi lệnh mở/đóng cửa", options: () => INDEX_OPTS("Đầu đọc") },
      { key: "door", label: "Cửa trên controller", section: "Gán thiết bị", kind: "select", hint: "Dùng để map sự kiện quẹt thẻ về làn", options: () => INDEX_OPTS("Cửa") },
      { key: "faceBoxId", label: "FaceBox", section: "Gán thiết bị", kind: "select", options: (l) => fromRows(l.faceboxes, "— Không dùng —") },
      { key: "status", label: "Trạng thái", section: "Loại làn", kind: "select", options: () => STATUS_OPTS },
    ],
  },
  {
    id: "controllers",
    label: "Controller",
    api: "/api/crud/controllers",
    defaults: { port: "8000", deviceType: "TAK.01", oemCode: "23456", status: "1" },
    fields: [
      { key: "id", label: "ID", section: "Nhận diện", required: true, placeholder: "ctrl-main", hint: "Mã duy nhất, không đổi sau khi tạo" },
      { key: "name", label: "Tên controller", section: "Nhận diện", required: true, placeholder: "TAK cổng chính" },
      { key: "ipAddress", label: "Địa chỉ IP", section: "Kết nối", required: true, placeholder: "192.168.1.100" },
      { key: "port", label: "Port", section: "Kết nối", kind: "number" },
      {
        key: "deviceType",
        label: "Loại thiết bị",
        section: "Loại thiết bị",
        kind: "select",
        options: () => [
          { value: "TAK.01", label: "TAK.01 (TCP)" },
          { value: "VHB.01", label: "VHB.01 (text)" },
        ],
      },
      { key: "oemCode", label: "Mã OEM", section: "Loại thiết bị", kind: "number" },
      { key: "status", label: "Trạng thái", section: "Loại thiết bị", kind: "select", options: () => STATUS_OPTS },
    ],
  },
  {
    id: "faceboxes",
    label: "FaceBox",
    api: "/api/crud/faceboxes",
    defaults: { port: "80", username: "admin", status: "1" },
    fields: [
      { key: "id", label: "ID", section: "Nhận diện", required: true, placeholder: "fb-main", hint: "Mã duy nhất, không đổi sau khi tạo" },
      { key: "name", label: "Tên FaceBox", section: "Nhận diện", required: true, placeholder: "FaceBox cổng chính" },
      { key: "deviceId", label: "Device ID (webhook)", section: "Nhận diện", hint: "Để trống sẽ dùng ID" },
      { key: "status", label: "Trạng thái", section: "Nhận diện", kind: "select", options: () => STATUS_OPTS },
      { key: "ipAddress", label: "Địa chỉ IP", section: "Kết nối", required: true, placeholder: "192.168.1.101" },
      { key: "port", label: "Port", section: "Kết nối", kind: "number" },
      { key: "username", label: "Tài khoản thiết bị", section: "Đăng nhập thiết bị" },
      { key: "password", label: "Mật khẩu thiết bị", section: "Đăng nhập thiết bị", kind: "password" },
    ],
  },
];

export default function DevicesPage() {
  const [tab, setTab] = useState<TabDef["id"]>("gates");
  const [lists, setLists] = useState<Lists>({ sites: [], gates: [], lanes: [], controllers: [], faceboxes: [] });
  const [status, setStatus] = useState<Record<string, unknown> | null>(null);
  const [form, setForm] = useState<Record<string, string>>(TABS[0]!.defaults);
  const [editing, setEditing] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const spec = TABS.find((t) => t.id === tab)!;
  const items = lists[spec.id];

  const load = useCallback(async () => {
    const [sites, gates, lanes, controllers, faceboxes, st] = await Promise.all([
      api<{ items: Row[] }>("/api/sites"),
      api<{ items: Row[] }>("/api/crud/gates"),
      api<{ items: Row[] }>("/api/crud/lanes"),
      api<{ items: Row[] }>("/api/crud/controllers"),
      api<{ items: Row[] }>("/api/crud/faceboxes"),
      api("/api/tak/status"),
    ]);
    setLists({
      sites: sites.items || [],
      gates: gates.items || [],
      lanes: lanes.items || [],
      controllers: controllers.items || [],
      faceboxes: faceboxes.items || [],
    });
    setStatus(st);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const optionsFor = useCallback((f: FieldDef) => (f.options ? f.options(lists) : []), [lists]);

  const labelOf = useMemo(
    () => (f: FieldDef, value: unknown) => {
      if (f.kind === "password") return value ? "••••••" : "";
      const v = String(value ?? "");
      if (f.kind === "select") return optionsFor(f).find((o) => o.value === v)?.label ?? (v || "—");
      return v;
    },
    [optionsFor],
  );

  // Gom trường theo mục, giữ thứ tự khai báo
  const sections = useMemo(() => {
    const out: { title: string; fields: FieldDef[] }[] = [];
    for (const f of spec.fields) {
      const s = out.find((x) => x.title === f.section);
      if (s) s.fields.push(f);
      else out.push({ title: f.section, fields: [f] });
    }
    return out;
  }, [spec]);

  function startNew(t: TabDef = spec) {
    setEditing(null);
    setForm({ ...t.defaults });
  }

  function switchTab(t: TabDef) {
    setTab(t.id);
    setMsg(null);
    startNew(t);
  }

  function startEdit(row: Row) {
    setEditing(String(row.id));
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(row)) next[k] = v == null ? "" : String(v);
    setForm(next);
    setMsg(null);
    document.getElementById("devices-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing && items.some((r) => String(r.id) === form.id?.trim())) {
      setMsg({ kind: "error", text: `ID "${form.id}" đã tồn tại. Bấm "Sửa" ở dòng tương ứng để cập nhật.` });
      return;
    }
    setSaving(true);
    const res = await api(spec.api, { body: form });
    setSaving(false);
    if (res.error) {
      setMsg({ kind: "error", text: res.error });
      return;
    }
    setMsg({ kind: "success", text: editing ? "Đã cập nhật" : "Đã thêm mới" });
    startNew();
    await load();
  }

  async function remove(row: Row) {
    if (!window.confirm(`Xóa ${spec.label} "${String(row.name)}" (${String(row.id)})?`)) return;
    const res = await api(`${spec.api}?id=${encodeURIComponent(String(row.id))}`, { method: "DELETE" });
    setMsg(res.error ? { kind: "error", text: res.error } : { kind: "success", text: "Đã xóa" });
    if (editing === String(row.id)) startNew();
    await load();
  }

  return (
    <AppShell>
      <PageHeader
        title="Cổng / làn / thiết bị"
        icon={<HardDrives size={26} aria-hidden="true" />}
        subtitle={
          <>
            Chế độ giả lập:{" "}
            <span className={`badge ${status?.simulate ? "badge-warn" : "badge-success"}`}>{status ? (status.simulate ? "Bật" : "Tắt") : "—"}</span>
          </>
        }
        actions={
          <Button
            icon={<Power size={18} aria-hidden="true" />}
            onClick={async () => {
              await api("/api/settings", { body: { key: "simulateDevices", value: status?.simulate ? "false" : "true" } });
              await load();
            }}
          >
            {status?.simulate ? "Tắt giả lập" : "Bật giả lập"}
          </Button>
        }
      />

      <div role="tablist" aria-label="Loại thiết bị" className="tabs mb-3">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="devices-panel"
            className="tab"
            onClick={() => switchTab(t)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div id="devices-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        <FormCard
          title={editing ? `Sửa ${spec.label}: ${editing}` : `Thêm ${spec.label} mới`}
          ariaLabel={editing ? `Sửa ${spec.label}` : `Thêm ${spec.label}`}
          icon={editing ? <PencilSimple size={20} aria-hidden="true" /> : <Plus size={20} aria-hidden="true" />}
          onSubmit={save}
          actions={
            <>
              {editing ? (
                <Button type="button" icon={<Plus size={18} aria-hidden="true" />} onClick={() => startNew()}>
                  Thêm mới
                </Button>
              ) : null}
              <Button type="submit" variant="primary" loading={saving} icon={<FloppyDisk size={18} aria-hidden="true" />}>
                {editing ? "Cập nhật" : "Lưu"}
              </Button>
            </>
          }
        >
          {sections.map((s) => (
            <FormSection key={s.title} title={s.title}>
              {s.fields.map((f) => {
                const common = { label: f.label, hint: f.hint, value: form[f.key] ?? "" };
                if (f.kind === "select") {
                  const opts = optionsFor(f);
                  const cur = form[f.key] ?? "";
                  // Giữ giá trị hiện có dù không còn trong danh mục (tránh mất dữ liệu khi sửa)
                  const extra = cur && !opts.some((o) => o.value === cur) ? [{ value: cur, label: `${cur} (không có trong danh mục)` }] : [];
                  return (
                    <SelectField key={f.key} {...common} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
                      {[...opts, ...extra].map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </SelectField>
                  );
                }
                return (
                  <TextField
                    key={f.key}
                    {...common}
                    type={f.kind === "password" ? "password" : "text"}
                    inputMode={f.kind === "number" ? "numeric" : undefined}
                    autoComplete={f.kind === "password" ? "new-password" : "off"}
                    placeholder={f.placeholder}
                    suffix={f.suffix}
                    required={f.required}
                    readOnly={f.key === "id" && editing !== null}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                  />
                );
              })}
            </FormSection>
          ))}
        </FormCard>

        {msg ? (
          <div className="mb-3">
            <Notice kind={msg.kind}>{msg.text}</Notice>
          </div>
        ) : null}

        <DataTable
          label={`Danh sách ${spec.label}`}
          isEmpty={items.length === 0}
          head={
            <>
              {spec.fields.map((f) => (
                <th key={f.key} scope="col">
                  {f.label}
                </th>
              ))}
              <th scope="col">Thao tác</th>
            </>
          }
        >
          {items.map((row) => (
            <tr key={String(row.id)}>
              {spec.fields.map((f) => (
                <td key={f.key} className={f.key === "id" ? "mono" : undefined}>
                  {labelOf(f, row[f.key])}
                </td>
              ))}
              <td>
                <div className="flex gap-2">
                  <Button size="sm" icon={<PencilSimple size={14} aria-hidden="true" />} aria-label={`Sửa ${String(row.name)}`} onClick={() => startEdit(row)}>
                    Sửa
                  </Button>
                  <Button size="sm" variant="danger" icon={<Trash size={14} aria-hidden="true" />} aria-label={`Xóa ${String(row.name)}`} onClick={() => remove(row)}>
                    Xóa
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </DataTable>
      </div>
    </AppShell>
  );
}
