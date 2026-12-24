"use client";

import { AppShell, money } from "@/components/app-shell";
import { api, Button, DataTable, Notice, PageHeader, SelectField, StatusBadge } from "@/components/ui";
import { ArrowClockwise, Bank, FileText, Link as LinkIcon, Play, Plugs, Receipt } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";

type Txn = {
  id: string;
  provider: string;
  externalId: string;
  amount: number;
  content: string;
  transactedAt: string;
  status: string;
  note: string | null;
  order: { id: string; code: string; status: string } | null;
};

type Job = {
  id: string;
  kind: string;
  orderCode: string | null;
  status: string;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string;
  externalId: string | null;
  lastError: string | null;
  createdAt: string;
};

type Overview = {
  config: {
    payment: {
      bankName: string;
      bankBin: string;
      accountNo: string;
      accountName: string;
      ttlMin: number;
      simulateAllowed: boolean;
      configured: boolean;
      sepay: boolean;
      casso: boolean;
    };
    misa: {
      mode: "simulate" | "live" | "off";
      vatRate: number;
      meinvoice: { enabled: boolean; configured: boolean; baseUrl: string; series: string };
      amis: { enabled: boolean; configured: boolean; baseUrl: string; accounts: Record<string, string> };
    };
  };
  counts: { transactions: Record<string, number>; jobs: Record<string, number>; pendingPayments: number };
  transactions: Txn[];
  jobs: Job[];
};

const PROVIDER: Record<string, string> = { sepay: "SePay", casso: "Casso", simulate: "Giả lập", manual: "Thủ công" };
const JOB_KIND: Record<string, string> = {
  meinvoice_publish: "Hoá đơn điện tử",
  amis_sale: "Chứng từ bán hàng",
  amis_refund: "Chứng từ hoàn tiền",
};
const MODE: Record<string, { label: string; tone: string }> = {
  simulate: { label: "Giả lập", tone: "warn" },
  live: { label: "Kết nối thật", tone: "success" },
  off: { label: "Tắt", tone: "neutral" },
};

const dt = (s: string) => new Date(s).toLocaleString("vi-VN", { hour12: false });

function Flag({ on, yes, no }: { on: boolean; yes: string; no: string }) {
  return <span className={`badge badge-${on ? "success" : "neutral"}`}>{on ? yes : no}</span>;
}

export default function IntegrationsPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [tab, setTab] = useState<"bank" | "misa" | "setup">("bank");
  const [txnStatus, setTxnStatus] = useState("");
  const [jobStatus, setJobStatus] = useState("");
  const [matchCode, setMatchCode] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    const qs = new URLSearchParams();
    if (txnStatus) qs.set("txnStatus", txnStatus);
    if (jobStatus) qs.set("jobStatus", jobStatus);
    const d = await api<Overview>(`/api/integrations?${qs}`);
    if (d.ok !== false) setData(d);
  }, [txnStatus, jobStatus]);

  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
    const t = setInterval(() => void load(), 10_000);
    return () => clearInterval(t);
  }, [load]);

  async function act(key: string, url: string, body: unknown, success: string) {
    setBusy(key);
    setMsg(null);
    const r = await api(url, { body });
    setBusy(null);
    setMsg(r.ok === false ? { kind: "error", text: r.error || "Thao tác thất bại" } : { kind: "success", text: success });
    await load();
  }

  const c = data?.config;
  const tc = data?.counts.transactions ?? {};
  const jc = data?.counts.jobs ?? {};
  const needAction = (tc.unmatched ?? 0) + (tc.amount_mismatch ?? 0) + (tc.late ?? 0) + (tc.duplicate ?? 0);

  return (
    <AppShell>
      <PageHeader
        title="Thanh toán & MISA"
        icon={<Plugs size={26} aria-hidden="true" />}
        subtitle="Chuyển khoản VietQR tự xác nhận qua webhook ngân hàng; hoá đơn điện tử meInvoice và chứng từ AMIS Kế toán"
        actions={
          <Button icon={<ArrowClockwise size={18} aria-hidden="true" />} onClick={() => void load()}>
            Làm mới
          </Button>
        }
      />

      {c ? (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3 mb-4">
          <section className="card" aria-labelledby="cfg-bank">
            <h2 id="cfg-bank" className="card-title">
              <Bank size={18} aria-hidden="true" />
              Tài khoản nhận tiền
            </h2>
            <p className="font-semibold">{c.payment.bankName}</p>
            <p className="mono">{c.payment.accountNo}</p>
            <p className="muted mb-2">{c.payment.accountName}</p>
            <div className="flex flex-wrap gap-1">
              <Flag on={c.payment.configured} yes="Đã cấu hình TK" no="TK mặc định (demo)" />
              <Flag on={c.payment.sepay} yes="SePay" no="SePay chưa bật" />
              <Flag on={c.payment.casso} yes="Casso" no="Casso chưa bật" />
            </div>
            <p className="hint">
              Mã QR hết hạn sau {c.payment.ttlMin} phút · {data.counts.pendingPayments} phiên đang chờ
            </p>
          </section>
          <section className="card" aria-labelledby="cfg-meinvoice">
            <h2 id="cfg-meinvoice" className="card-title">
              <FileText size={18} aria-hidden="true" />
              MISA meInvoice
            </h2>
            <p className="mb-2">
              <span className={`badge badge-${MODE[c.misa.mode]?.tone}`}>{MODE[c.misa.mode]?.label}</span>
            </p>
            <div className="flex flex-wrap gap-1 mb-2">
              <Flag on={c.misa.meinvoice.enabled} yes="Đang bật" no="Đang tắt" />
              <Flag on={c.misa.meinvoice.configured} yes="Có tài khoản" no="Chưa có tài khoản" />
            </div>
            <p className="hint">
              Ký hiệu {c.misa.meinvoice.series} · VAT {c.misa.vatRate}% (giá vé đã gồm VAT)
            </p>
          </section>
          <section className="card" aria-labelledby="cfg-amis">
            <h2 id="cfg-amis" className="card-title">
              <Receipt size={18} aria-hidden="true" />
              MISA AMIS Kế toán
            </h2>
            <div className="flex flex-wrap gap-1 mb-2">
              <Flag on={c.misa.amis.enabled} yes="Đang bật" no="Đang tắt" />
              <Flag on={c.misa.amis.configured} yes="Đã kết nối" no="Chưa kết nối" />
            </div>
            <p className="hint">
              Doanh thu {c.misa.amis.accounts.revenue} · Tiền mặt {c.misa.amis.accounts.cash} · Ngân hàng {c.misa.amis.accounts.bank} · Công nợ{" "}
              {c.misa.amis.accounts.receivable} · VAT {c.misa.amis.accounts.vatOut}
            </p>
          </section>
        </div>
      ) : null}

      {c?.misa.mode === "simulate" ? (
        <div className="mb-3">
          <Notice kind="info">
            MISA đang chạy chế độ giả lập: luồng hoá đơn / chứng từ chạy đầy đủ nhưng chưa gửi sang MISA. Khi có tài khoản, điền khoá trong
            .env và đặt MISA_MODE=live.
          </Notice>
        </div>
      ) : null}
      {msg ? (
        <div className="mb-3">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      ) : null}

      <div role="tablist" aria-label="Nhóm tích hợp" className="tabs mb-3">
        {(
          [
            ["bank", `Giao dịch ngân hàng${needAction ? ` (${needAction} cần xử lý)` : ""}`],
            ["misa", `Đồng bộ MISA${jc.failed ? ` (${jc.failed} lỗi)` : ""}`],
            ["setup", "Hướng dẫn cấu hình"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls="integrations-panel"
            className="tab"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div id="integrations-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "bank" ? (
          <>
            <div className="toolbar mb-3">
              <SelectField label="Lọc trạng thái" value={txnStatus} onChange={(e) => setTxnStatus(e.target.value)}>
                <option value="">Tất cả</option>
                <option value="unmatched">Chưa khớp</option>
                <option value="amount_mismatch">Lệch số tiền</option>
                <option value="late">Về trễ</option>
                <option value="duplicate">Chuyển trùng</option>
                <option value="matched">Đã khớp</option>
                <option value="ignored">Bỏ qua</option>
              </SelectField>
            </div>
            <DataTable
              label="Giao dịch tiền vào"
              isEmpty={!data?.transactions.length}
              empty="Chưa có giao dịch nào từ ngân hàng"
              head={
                <>
                  <th scope="col">Thời gian</th>
                  <th scope="col">Nguồn</th>
                  <th scope="col" className="num">
                    Số tiền
                  </th>
                  <th scope="col">Nội dung CK</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Đơn</th>
                  <th scope="col">Xử lý</th>
                </>
              }
            >
              {data?.transactions.map((t) => (
                <tr key={t.id}>
                  <td className="whitespace-nowrap">{dt(t.transactedAt)}</td>
                  <td>{PROVIDER[t.provider] ?? t.provider}</td>
                  <td className="num">{money(t.amount)}</td>
                  <td>
                    <div className="mono text-xs" style={{ maxWidth: 280, overflowWrap: "anywhere" }}>
                      {t.content}
                    </div>
                    {t.note ? <div className="hint">{t.note}</div> : null}
                  </td>
                  <td>
                    <StatusBadge value={t.status} />
                  </td>
                  <td className="mono">{t.order?.code ?? "—"}</td>
                  <td>
                    {t.status !== "matched" && t.status !== "ignored" ? (
                      <form
                        className="flex flex-wrap gap-1 items-center"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void act(
                            t.id + "match",
                            `/api/integrations/bank-transactions/${t.id}`,
                            { action: "match", orderCode: matchCode[t.id] || t.order?.code || "" },
                            "Đã khớp giao dịch và phát hành vé",
                          );
                        }}
                      >
                        <label className="sr-only" htmlFor={`match-${t.id}`}>
                          Mã đơn cần khớp
                        </label>
                        <input
                          id={`match-${t.id}`}
                          className="field"
                          style={{ width: 150, minHeight: 32 }}
                          placeholder={t.order?.code ?? "Mã đơn"}
                          value={matchCode[t.id] ?? ""}
                          onChange={(e) => setMatchCode({ ...matchCode, [t.id]: e.target.value })}
                        />
                        <Button type="submit" size="sm" variant="primary" loading={busy === t.id + "match"} disabled={busy !== null}>
                          Khớp
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy !== null}
                          onClick={() => {
                            const note = window.prompt("Lý do bỏ qua giao dịch (vd: không phải tiền bán vé, đã hoàn cho khách)");
                            if (note) void act(t.id + "ignore", `/api/integrations/bank-transactions/${t.id}`, { action: "ignore", note }, "Đã bỏ qua giao dịch");
                          }}
                        >
                          Bỏ qua
                        </Button>
                      </form>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
          </>
        ) : null}

        {tab === "misa" ? (
          <>
            <div className="toolbar mb-3 items-end">
              <SelectField label="Lọc trạng thái" value={jobStatus} onChange={(e) => setJobStatus(e.target.value)}>
                <option value="">Tất cả</option>
                <option value="pending">Đang chờ</option>
                <option value="running">Đang chạy</option>
                <option value="failed">Lỗi</option>
                <option value="success">Thành công</option>
                <option value="cancelled">Đã huỷ</option>
              </SelectField>
              <Button
                icon={<Play size={18} aria-hidden="true" />}
                loading={busy === "run"}
                disabled={busy !== null}
                onClick={() => act("run", "/api/integrations/jobs/run", {}, "Đã chạy hàng đợi đồng bộ")}
              >
                Chạy hàng đợi ngay
              </Button>
            </div>
            <DataTable
              label="Job đồng bộ MISA"
              isEmpty={!data?.jobs.length}
              empty="Chưa có dữ liệu đồng bộ"
              head={
                <>
                  <th scope="col">Tạo lúc</th>
                  <th scope="col">Loại</th>
                  <th scope="col">Đơn</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col" className="num">
                    Lần thử
                  </th>
                  <th scope="col">Mã phía MISA / lỗi</th>
                  <th scope="col">Thao tác</th>
                </>
              }
            >
              {data?.jobs.map((j) => (
                <tr key={j.id}>
                  <td className="whitespace-nowrap">{dt(j.createdAt)}</td>
                  <td>{JOB_KIND[j.kind] ?? j.kind}</td>
                  <td className="mono">{j.orderCode ?? "—"}</td>
                  <td>
                    <StatusBadge value={j.status} label={j.status === "pending" ? "Đang chờ" : undefined} />
                    {j.status === "pending" && j.attempts > 0 ? <div className="hint">Thử lại lúc {dt(j.nextAttemptAt)}</div> : null}
                  </td>
                  <td className="num">
                    {j.attempts}/{j.maxAttempts}
                  </td>
                  <td>
                    {j.externalId ? <div className="mono text-xs">{j.externalId}</div> : null}
                    {j.lastError ? (
                      <div className="hint" style={{ color: "var(--tone-danger)", maxWidth: 320, overflowWrap: "anywhere" }}>
                        {j.lastError}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <div className="flex gap-1">
                      {j.status === "failed" || j.status === "pending" ? (
                        <Button
                          size="sm"
                          variant="primary"
                          loading={busy === j.id + "retry"}
                          disabled={busy !== null}
                          onClick={() => act(j.id + "retry", `/api/integrations/jobs/${j.id}`, { action: "retry" }, "Đã chạy lại job")}
                        >
                          Thử lại
                        </Button>
                      ) : null}
                      {j.status === "failed" || j.status === "pending" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy !== null}
                          onClick={() => {
                            if (window.confirm("Huỷ job này? Dữ liệu sẽ không được đẩy sang MISA (cần nhập tay)."))
                              void act(j.id + "cancel", `/api/integrations/jobs/${j.id}`, { action: "cancel" }, "Đã huỷ job");
                          }}
                        >
                          Huỷ
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </DataTable>
          </>
        ) : null}

        {tab === "setup" ? (
          <div className="grid lg:grid-cols-2 gap-3">
            <section className="card" aria-labelledby="setup-bank">
              <h2 id="setup-bank" className="card-title">
                <LinkIcon size={18} aria-hidden="true" />
                Webhook ngân hàng
              </h2>
              <ol className="flex flex-col gap-2 list-decimal pl-5">
                <li>
                  Khai báo tài khoản nhận tiền: <span className="mono">VIETQR_BANK_BIN</span>, <span className="mono">VIETQR_ACCOUNT_NO</span>,{" "}
                  <span className="mono">VIETQR_ACCOUNT_NAME</span>, <span className="mono">VIETQR_BANK_NAME</span>.
                </li>
                <li>
                  SePay → Webhooks → thêm URL <span className="mono break-all">{origin}/api/payments/webhook/sepay</span>, chứng thực{" "}
                  <b>API Key</b>, đặt cùng giá trị vào <span className="mono">SEPAY_WEBHOOK_API_KEY</span>.
                </li>
                <li>
                  Hoặc Casso → Webhook → URL <span className="mono break-all">{origin}/api/payments/webhook/casso</span>, Secure Token đặt vào{" "}
                  <span className="mono">CASSO_SECURE_TOKEN</span>.
                </li>
                <li>
                  Tắt nút giả lập khi chạy thật: <span className="mono">PAYMENT_SIMULATE=false</span>.
                </li>
              </ol>
            </section>
            <section className="card" aria-labelledby="setup-misa">
              <h2 id="setup-misa" className="card-title">
                <Plugs size={18} aria-hidden="true" />
                Kết nối MISA
              </h2>
              <ol className="flex flex-col gap-2 list-decimal pl-5">
                <li>
                  meInvoice: <span className="mono">MISA_MEINVOICE_APP_ID</span>, <span className="mono">MISA_MEINVOICE_TAX_CODE</span>,{" "}
                  <span className="mono">MISA_MEINVOICE_USERNAME</span>, <span className="mono">MISA_MEINVOICE_PASSWORD</span>,{" "}
                  <span className="mono">MISA_MEINVOICE_SERIES</span> (ký hiệu HĐ đã đăng ký).
                </li>
                <li>
                  AMIS Kế toán: <span className="mono">MISA_AMIS_APP_ID</span>, <span className="mono">MISA_AMIS_ACCESS_CODE</span>,{" "}
                  <span className="mono">MISA_AMIS_ORG_COMPANY_CODE</span>; tài khoản hạch toán qua <span className="mono">MISA_ACC_*</span>.
                </li>
                <li>
                  Chạy thử trên môi trường test của MISA, đối chiếu tên trường với tài liệu tích hợp được cấp, rồi đặt{" "}
                  <span className="mono">MISA_MODE=live</span>.
                </li>
                <li>Job lỗi tự thử lại (1, 5, 15, 60 phút… tối đa 8 lần); sau đó xử lý tay ở tab “Đồng bộ MISA”.</li>
              </ol>
            </section>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
