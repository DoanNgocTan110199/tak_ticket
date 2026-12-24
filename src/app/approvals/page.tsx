"use client";

import { AppShell, money } from "@/components/app-shell";
import { api, Button, DataTable, Notice, PageHeader, StatusBadge } from "@/components/ui";
import { CheckCircle } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";

type Approval = {
  id: string;
  kindLabel: string;
  status: string;
  amount: number;
  summary: string;
  reason: string;
  siteName: string | null;
  requestedByName: string;
  decidedByName: string | null;
  decisionReason: string | null;
  expiresAt: string;
  createdAt: string;
  isMine: boolean;
};

const STATUS_LABEL: Record<string, string> = {
  pending: "Chờ duyệt",
  approved: "Đã duyệt",
  rejected: "Đã từ chối",
  expired: "Hết hạn",
  failed: "Thực thi lỗi",
  processing: "Đang thực thi",
};

export default function ApprovalsPage() {
  const [pending, setPending] = useState<Approval[]>([]);
  const [mine, setMine] = useState<Approval[]>([]);
  const [canApprove, setCanApprove] = useState(false);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const d = await api<{ canApprove: boolean; pending: Approval[]; mine: Approval[] }>("/api/approvals");
    setCanApprove(Boolean(d.canApprove));
    setPending(d.pending || []);
    setMine(d.mine || []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(a: Approval, decision: "approve" | "reject") {
    const reason = window.prompt(
      decision === "approve" ? `Lý do duyệt: ${a.summary}` : `Lý do từ chối: ${a.summary}`,
    );
    if (!reason || reason.trim().length < 3) {
      setMsg({ kind: "error", text: "Cần ghi lý do duyệt/từ chối (tối thiểu 3 ký tự)" });
      return;
    }
    setBusy(a.id + decision);
    const r = await api(`/api/approvals/${a.id}/decide`, { body: { decision, reason: reason.trim() } });
    setBusy(null);
    setMsg(
      r.ok === false
        ? { kind: "error", text: r.error || "Không xử lý được đề xuất" }
        : { kind: "success", text: decision === "approve" ? "Đã duyệt và thực thi đề xuất" : "Đã từ chối đề xuất" },
    );
    await load();
  }

  return (
    <AppShell>
      <PageHeader title="Chờ duyệt — duyệt 2 bước" icon={<CheckCircle size={26} aria-hidden="true" />} />
      {msg ? (
        <div className="mb-3">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      ) : null}

      {canApprove ? (
        <>
          <h2 className="mb-2 font-semibold">Đề xuất đang chờ duyệt</h2>
          <DataTable
            label="Đề xuất chờ duyệt"
            isEmpty={pending.length === 0}
            empty="Không có đề xuất nào chờ duyệt"
            head={
              <>
                <th scope="col">Việc đề xuất</th>
                <th scope="col" className="num">Số tiền</th>
                <th scope="col">Người đề xuất</th>
                <th scope="col">Lý do</th>
                <th scope="col">Hạn duyệt</th>
                <th scope="col">Thao tác</th>
              </>
            }
          >
            {pending.map((a) => (
              <tr key={a.id}>
                <td>
                  <div className="font-medium">{a.summary}</div>
                  <div className="hint">{a.kindLabel}{a.siteName ? ` · ${a.siteName}` : ""}</div>
                </td>
                <td className="num">{money(a.amount)}</td>
                <td>{a.requestedByName}{a.isMine ? " (của bạn — cần người khác duyệt)" : ""}</td>
                <td>{a.reason}</td>
                <td className="whitespace-nowrap">{new Date(a.expiresAt).toLocaleString("vi-VN")}</td>
                <td>
                  <div className="flex gap-2">
                    <Button size="sm" variant="primary" disabled={a.isMine} loading={busy === a.id + "approve"} onClick={() => decide(a, "approve")}>
                      Duyệt
                    </Button>
                    <Button size="sm" variant="danger" disabled={a.isMine} loading={busy === a.id + "reject"} onClick={() => decide(a, "reject")}>
                      Từ chối
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </DataTable>
        </>
      ) : null}

      <h2 className="mb-2 mt-5 font-semibold">Đề xuất của tôi</h2>
      <DataTable
        label="Đề xuất của tôi"
        isEmpty={mine.length === 0}
        empty="Bạn chưa có đề xuất nào"
        head={
          <>
            <th scope="col">Việc đề xuất</th>
            <th scope="col" className="num">Số tiền</th>
            <th scope="col">Trạng thái</th>
            <th scope="col">Người duyệt / lý do</th>
          </>
        }
      >
        {mine.map((a) => (
          <tr key={a.id}>
            <td>
              <div className="font-medium">{a.summary}</div>
              <div className="hint">{a.kindLabel} · {new Date(a.createdAt).toLocaleString("vi-VN")}</div>
            </td>
            <td className="num">{money(a.amount)}</td>
            <td>
              <StatusBadge value={a.status} label={STATUS_LABEL[a.status] ?? a.status} />
            </td>
            <td>
              {a.decidedByName ? `${a.decidedByName}` : "—"}
              {a.decisionReason ? <div className="hint">{a.decisionReason}</div> : null}
            </td>
          </tr>
        ))}
      </DataTable>
    </AppShell>
  );
}
