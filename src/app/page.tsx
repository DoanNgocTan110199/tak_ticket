"use client";

import { AppShell, money } from "@/components/app-shell";
import { PageHeader, Stat } from "@/components/ui";
import { Barricade, CurrencyCircleDollar, HardDrives, Ticket } from "@phosphor-icons/react";
import { useEffect, useState } from "react";

export default function HomePage() {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [status, setStatus] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    fetch("/api/reports/summary")
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData({}));
    fetch("/api/tak/status")
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => null);
  }, []);

  const controllers = Array.isArray(status?.controllers) ? (status?.controllers as unknown[]).length : 0;

  return (
    <AppShell>
      <PageHeader title="Tổng quan vận hành" subtitle="Doanh thu, vé phát hành và trạng thái thiết bị" />
      <div className="grid sm:grid-cols-3 gap-3 mb-4">
        <Stat
          label="Doanh thu thuần"
          icon={<CurrencyCircleDollar size={16} aria-hidden="true" />}
          value={data ? money(Number(data.netRevenue || 0)) : "—"}
        />
        <Stat
          label="Vé đã phát hành"
          icon={<Ticket size={16} aria-hidden="true" />}
          value={String(data?.issuedTickets ?? "—")}
        />
        <Stat
          label="Lượt cho phép qua cổng"
          icon={<Barricade size={16} aria-hidden="true" />}
          value={String(data?.allowUsages ?? "—")}
        />
      </div>
      <section className="card" aria-labelledby="dev-title">
        <h2 id="dev-title" className="card-title">
          <HardDrives size={18} aria-hidden="true" />
          Thiết bị
        </h2>
        <dl className="grid sm:grid-cols-3 gap-3">
          <div>
            <dt className="stat-label">Chế độ giả lập</dt>
            <dd className="mt-1">
              <span className={`badge ${status?.simulate ? "badge-warn" : "badge-success"}`}>
                {status ? (status.simulate ? "Đang giả lập" : "Thiết bị thật") : "—"}
              </span>
            </dd>
          </div>
          <div>
            <dt className="stat-label">Cổng</dt>
            <dd className="mt-1 font-semibold">{String(status?.gates ?? "—")}</dd>
          </div>
          <div>
            <dt className="stat-label">Controller TAK</dt>
            <dd className="mt-1 font-semibold">{controllers}</dd>
          </div>
        </dl>
      </section>
    </AppShell>
  );
}
