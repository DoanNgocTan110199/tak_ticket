"use client";

import { AppShell } from "@/components/app-shell";
import { api, Button, FormCard, FormSection, Notice, PageHeader, SelectField, TextField } from "@/components/ui";
import { FloppyDisk, Sliders } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useState } from "react";

type Item = {
  key: string;
  tab: "payment" | "misa";
  section: string;
  label: string;
  hint?: string;
  kind: "text" | "number" | "boolean" | "select" | "secret";
  options?: { value: string; label: string }[];
  suffix?: string;
  placeholder?: string;
  advanced?: boolean;
  value: string;
  source: "db" | "env" | "default";
  hasValue: boolean;
};

const TABS = [
  { id: "payment", label: "Thanh toán", description: "Tài khoản nhận tiền VietQR, thời hạn phiên thanh toán và webhook ngân hàng" },
  { id: "misa", label: "MISA", description: "Kết nối hoá đơn điện tử meInvoice và chứng từ AMIS Kế toán" },
] as const;

const SOURCE: Record<Item["source"], string> = {
  db: "Đã lưu trên hệ thống",
  env: "Đang lấy từ file .env (lưu để ghi đè)",
  default: "Giá trị mặc định",
};

export default function AppSettingsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("payment");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    const d = await api<{ items: Item[] }>("/api/app-settings");
    if (d.ok === false) {
      setForbidden(true);
      return;
    }
    setItems(d.items);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const current = TABS.find((t) => t.id === tab)!;
  const sections = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const i of items.filter((x) => x.tab === tab)) map.set(i.section, [...(map.get(i.section) ?? []), i]);
    return [...map.entries()];
  }, [items, tab]);
  const dirtyKeys = items.filter((i) => i.tab === tab && edits[i.key] !== undefined && (i.kind === "secret" ? edits[i.key] !== "" : edits[i.key] !== i.value)).map((i) => i.key);

  async function put(values: Record<string, string | null>, okText: string, key: string) {
    setBusy(key);
    setMsg(null);
    const r = await api<{ items: Item[] }>("/api/app-settings", { method: "PUT", body: { values } });
    setBusy(null);
    if (r.ok === false || r.error) {
      setMsg({ kind: "error", text: r.error || "Không lưu được" });
      return;
    }
    setItems(r.items);
    setEdits((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in values))));
    setMsg({ kind: "success", text: okText });
  }

  function renderField(i: Item) {
    const val = edits[i.key] ?? i.value;
    const set = (v: string) => setEdits((e) => ({ ...e, [i.key]: v }));
    const secret = i.kind === "secret";
    const control =
      i.kind === "select" ? (
        <SelectField label={i.label} hint={i.hint} value={val} onChange={(e) => set(e.target.value)}>
          {i.options!.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
          {!i.options!.some((o) => o.value === val) ? <option value={val}>{val}</option> : null}
        </SelectField>
      ) : (
        <TextField
          label={i.label}
          hint={i.hint}
          suffix={i.suffix}
          type={secret ? "password" : "text"}
          inputMode={i.kind === "number" ? "numeric" : undefined}
          autoComplete={secret ? "new-password" : "off"}
          placeholder={secret ? (i.hasValue ? "•••••••• (đã có — nhập để thay)" : "Chưa nhập") : i.placeholder}
          value={val}
          onChange={(e) => set(e.target.value)}
        />
      );
    return (
      <div key={i.key}>
        {control}
        <div className="hint flex flex-wrap items-center gap-2" style={{ marginTop: 2 }}>
          <span>{secret && i.hasValue && i.source === "db" ? "Đã lưu (mã hoá)" : SOURCE[i.source]}</span>
          {i.source === "db" ? (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ minHeight: 24, padding: "0 6px" }}
              disabled={busy !== null}
              onClick={() => {
                const ask = secret ? "Xoá giá trị đã lưu?" : "Bỏ giá trị đã lưu và dùng lại .env / mặc định?";
                if (window.confirm(ask)) void put({ [i.key]: null }, `Đã đặt lại “${i.label}”`, i.key + "reset");
              }}
            >
              {secret ? "Xoá" : "Đặt lại"}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <AppShell>
      <PageHeader
        title="Tham số hệ thống"
        icon={<Sliders size={26} aria-hidden="true" />}
        subtitle="Cấu hình lưu trong cơ sở dữ liệu, đổi trực tiếp tại đây, có hiệu lực sau vài giây, không cần sửa file .env hay khởi động lại"
      />
      {forbidden ? <Notice kind="error">Chỉ quản trị viên mới xem và sửa được tham số hệ thống.</Notice> : null}
      {msg ? (
        <div className="mb-3">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      ) : null}

      <div role="tablist" aria-label="Nhóm tham số" className="tabs mb-3">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls="app-settings-panel" className="tab" onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      <div id="app-settings-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        <FormCard
          title={current.label}
          description={current.description}
          icon={<Sliders size={20} aria-hidden="true" />}
          showRequiredNote={false}
          onSubmit={(e) => {
            e.preventDefault();
            const values = Object.fromEntries(dirtyKeys.map((k) => [k, edits[k]!]));
            void put(values, `Đã lưu ${dirtyKeys.length} tham số`, "save");
          }}
          actions={
            <>
              <Button type="button" disabled={dirtyKeys.length === 0 || busy !== null} onClick={() => setEdits({})}>
                Bỏ thay đổi
              </Button>
              <Button type="submit" variant="primary" loading={busy === "save"} disabled={dirtyKeys.length === 0 || busy !== null} icon={<FloppyDisk size={18} aria-hidden="true" />}>
                {dirtyKeys.length ? `Lưu ${dirtyKeys.length} thay đổi` : "Lưu"}
              </Button>
            </>
          }
        >
          {sections.map(([title, list]) => {
            const basic = list.filter((i) => !i.advanced);
            const adv = list.filter((i) => i.advanced);
            return (
              <FormSection key={title} title={title}>
                {basic.map(renderField)}
                {adv.length ? (
                  <details style={{ gridColumn: "1 / -1" }}>
                    <summary className="muted" style={{ cursor: "pointer", marginBottom: 8 }}>
                      Nâng cao ({adv.length}) — URL, đường dẫn API, mã loại chứng từ
                    </summary>
                    <div className="field-grid">{adv.map(renderField)}</div>
                  </details>
                ) : null}
              </FormSection>
            );
          })}
        </FormCard>
        {tab === "misa" ? (
          <p className="hint mt-3">Tên trường và đường dẫn API MISA cần đối chiếu với tài liệu tích hợp MISA cấp cho doanh nghiệp trước khi chuyển sang “Kết nối thật”.</p>
        ) : (
          <p className="hint mt-3">Tài khoản ngân hàng thật phải khớp với tài khoản đã gắn SePay / Casso, nếu không tiền về sẽ không được tự xác nhận.</p>
        )}
      </div>
    </AppShell>
  );
}
