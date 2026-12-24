"use client";

import { AppShell } from "@/components/app-shell";
import { api, Button, DataTable, Notice, PageHeader, reasonLabel, SelectField, StatusBadge, TextField } from "@/components/ui";
import { Barricade, CheckCircle, LockOpen, QrCode, XCircle } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";

type Lane = { id: string; name: string; laneType: number };
type EventRow = {
  id: string;
  at: string;
  ticketCode?: string | null;
  result: string;
  reason?: string | null;
  barrierOpened: boolean;
  laneId: string;
};
type ScanResult = { result?: string; reason?: string; barrierOpened?: boolean; ticketCode?: string; error?: string };

export default function GatePage() {
  const [lanes, setLanes] = useState<Lane[]>([]);
  const [laneId, setLaneId] = useState("");
  const [code, setCode] = useState("");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [manualMsg, setManualMsg] = useState<string | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const l = await api<{ items: Lane[] }>("/api/crud/lanes");
    setLanes(l.items || []);
    setLaneId((cur) => cur || l.items?.[0]?.id || "");
    const e = await api<{ items: EventRow[] }>("/api/events");
    setEvents(e.items || []);
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [load]);

  async function scan(e?: React.FormEvent) {
    e?.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setManualMsg(null);
    const data = await api<ScanResult>("/api/gate/validate", { body: { ticketCode: code, laneId, open: true } });
    setResult(data);
    setBusy(false);
    setCode("");
    codeRef.current?.focus();
    await load();
  }

  const allowed = result?.result === "Allow";

  return (
    <AppShell>
      <PageHeader
        title="Soát vé tại cổng"
        icon={<Barricade size={26} aria-hidden="true" />}
        subtitle="Máy chủ xác thực vé rồi mới mở barrier. Quét bằng đầu đọc (gõ phím) hoặc nhập tay."
      />
      <form className="card mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[220px_1fr_auto_auto] items-end" onSubmit={scan}>
        <SelectField label="Làn" value={laneId} onChange={(e) => setLaneId(e.target.value)}>
          {lanes.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name} ({l.laneType === 2 ? "ra" : "vào"})
            </option>
          ))}
        </SelectField>
        <TextField
          ref={codeRef}
          className="sm:col-span-2 xl:col-span-1"
          label="Mã vé / QR"
          placeholder="TK…"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoFocus
          autoComplete="off"
          inputMode="text"
          style={{ minHeight: 48, fontSize: 16 }}
        />
        <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!code.trim() || !laneId} icon={<QrCode size={20} aria-hidden="true" />}>
          Xác thực & mở cổng
        </Button>
        <Button
          type="button"
          size="lg"
          icon={<LockOpen size={20} aria-hidden="true" />}
          onClick={async () => {
            const r = await api("/api/lane/barrier", { body: { laneId, action: "open" } });
            setManualMsg(r.ok === false ? r.error || "Mở tay thất bại" : "Đã gửi lệnh mở tay");
          }}
        >
          Mở tay
        </Button>
      </form>

      {manualMsg ? (
        <div className="mb-4">
          <Notice kind="info">{manualMsg}</Notice>
        </div>
      ) : null}

      <div aria-live="polite" className="mb-4">
        {result ? (
          <div className="scan-result" style={{ color: allowed ? "var(--tone-success)" : "var(--tone-danger)", background: allowed ? "var(--tone-success-bg)" : "var(--tone-danger-bg)" }}>
            {allowed ? <CheckCircle size={56} weight="fill" aria-hidden="true" /> : <XCircle size={56} weight="fill" aria-hidden="true" />}
            <div>
              <div className="scan-title">{allowed ? "CHO PHÉP QUA" : "TỪ CHỐI"}</div>
              <div className="scan-sub">
                {result.reason ? reasonLabel(result.reason) : allowed ? "Vé hợp lệ" : result.error || ""}
                {result.ticketCode ? <span className="mono"> · {result.ticketCode}</span> : null}
                {result.barrierOpened ? " · Đã mở barrier" : allowed ? "" : " · Barrier giữ đóng"}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <h2 className="mb-2">Nhật ký gần đây</h2>
      <DataTable
        label="Nhật ký soát vé"
        isEmpty={events.length === 0}
        empty="Chưa có lượt quét nào"
        head={
          <>
            <th scope="col">Thời gian</th>
            <th scope="col">Vé</th>
            <th scope="col">Kết quả</th>
            <th scope="col">Lý do</th>
            <th scope="col">Barrier</th>
          </>
        }
      >
        {events.map((e) => (
          <tr key={e.id}>
            <td>{new Date(e.at).toLocaleString("vi-VN")}</td>
            <td className="mono">{e.ticketCode || "—"}</td>
            <td>
              <StatusBadge value={e.result} />
            </td>
            <td>{reasonLabel(e.reason)}</td>
            <td>{e.barrierOpened ? "Đã mở" : "—"}</td>
          </tr>
        ))}
      </DataTable>
    </AppShell>
  );
}
