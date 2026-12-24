"use client";

import { AppShell, money } from "@/components/app-shell";
import { Notice, PageHeader, Stat } from "@/components/ui";
import { Barricade, ChartBar, CurrencyCircleDollar, Ticket } from "@phosphor-icons/react";
import { useEffect, useState } from "react";

export default function ReportsPage() {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [recon, setRecon] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    fetch("/api/reports/summary")
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData({}));
    fetch("/api/reports/reconciliation")
      .then((r) => r.json())
      .then(setRecon)
      .catch(() => setRecon({}));
  }, []);

  const mismatches = (recon?.mismatches as string[] | undefined) ?? [];

  return (
    <AppShell>
      <PageHeader title="Báo cáo & đối soát" icon={<ChartBar size={26} aria-hidden="true" />} />
      <div className="grid sm:grid-cols-3 gap-3 mb-4">
        <Stat label="Doanh thu thuần" icon={<CurrencyCircleDollar size={16} aria-hidden="true" />} value={money(Number(data?.netRevenue || 0))} />
        <Stat label="Vé phát hành" icon={<Ticket size={16} aria-hidden="true" />} value={String(data?.issuedTickets ?? 0)} />
        <Stat label="Lượt vào" icon={<Barricade size={16} aria-hidden="true" />} value={String(data?.allowUsages ?? 0)} />
      </div>
      <section className="card" aria-labelledby="recon-title">
        <h2 id="recon-title" className="card-title">
          Đối soát
        </h2>
        {recon ? (
          <Notice kind={recon.balanced ? "success" : "error"}>
            {recon.balanced ? "Khớp — đơn, thanh toán và vé cân đối." : `Lệch: ${mismatches.join("; ") || "xem chi tiết bên dưới"}`}
          </Notice>
        ) : (
          <p className="muted">Đang tính…</p>
        )}
        <details className="mt-3">
          <summary className="cursor-pointer muted">Chi tiết kỹ thuật (JSON)</summary>
          <pre className="mono muted mt-2 overflow-auto" style={{ maxHeight: 320 }}>
            {JSON.stringify(recon, null, 2)}
          </pre>
        </details>
      </section>
    </AppShell>
  );
}
