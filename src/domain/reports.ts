import { prisma } from "@/lib/db";

export async function summaryReport(from?: Date, to?: Date, siteIds?: string[] | null) {
  const orderSite = siteIds ? { siteId: { in: siteIds } } : {};
  const createdAt = from || to ? { gte: from, lte: to } : undefined;
  const at = createdAt;

  const [orders, payments, tickets, usages, agents] = await Promise.all([
    prisma.order.groupBy({ by: ["status", "channel"], _count: true, _sum: { total: true }, where: { createdAt, ...orderSite } }),
    prisma.payment.groupBy({ by: ["status", "method"], _count: true, _sum: { amount: true }, where: { createdAt, ...(siteIds ? { order: orderSite } : {}) } }),
    prisma.ticket.groupBy({ by: ["status"], _count: true, where: { issuedAt: at, ...(siteIds ? { order: orderSite } : {}) } }),
    prisma.ticketUsage.count({ where: { result: "Allow", at, ...(siteIds ? { ticket: { order: orderSite } } : {}) } }),
    prisma.agent.findMany({ select: { id: true, code: true, name: true, creditLimit: true, creditUsed: true, status: true } }),
  ]);

  const paySuccess = payments.filter((p) => p.status === "success").reduce((s, p) => s + (p._sum.amount || 0), 0);
  const payRefund = payments.filter((p) => p.status === "refunded").reduce((s, p) => s + (p._sum.amount || 0), 0);
  const issued = tickets.filter((t) => t.status !== "cancelled").reduce((s, t) => s + t._count, 0);

  return {
    orders,
    payments,
    tickets,
    allowUsages: usages,
    netRevenue: paySuccess - payRefund,
    issuedTickets: issued,
    agents,
  };
}

export async function reconciliation() {
  const summary = await summaryReport();
  const mismatches: string[] = [];
  const paidOrders = await prisma.order.count({ where: { status: { in: ["paid", "issued", "refunded"] } } });
  const successPays = await prisma.payment.count({ where: { status: "success" } });
  if (paidOrders > successPays) mismatches.push("Có đơn paid/issued thiếu payment success");
  const orphanTickets = await prisma.ticket.count({
    where: {
      status: { in: ["issued", "partial"] },
      order: { status: { in: ["draft", "pending_payment", "cancelled", "refunded"] } },
    },
  });
  if (orphanTickets) mismatches.push("Có vé còn hiệu lực gắn đơn chưa thanh toán/đã huỷ");

  const hourAgo = new Date(Date.now() - 3600_000);
  const [txnGroups, jobGroups, invoiceGroups, vietqrNoBank, stuckIssuing, stalePendingInvoices] = await Promise.all([
    prisma.bankTransaction.groupBy({ by: ["status"], _count: { _all: true }, _sum: { amount: true } }),
    prisma.integrationJob.groupBy({ by: ["kind", "status"], _count: { _all: true } }),
    prisma.invoice.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.payment.count({
      where: { method: "vietqr", status: "success", confirmedBy: { in: ["webhook", "simulate"] }, bankTransactions: { none: {} } },
    }),
    prisma.order.count({ where: { status: "issuing", updatedAt: { lt: new Date(Date.now() - 5 * 60_000) } } }),
    prisma.invoice.count({ where: { status: "pending", issuedAt: { lt: hourAgo } } }),
  ]);
  const txn = Object.fromEntries(txnGroups.map((g) => [g.status, { count: g._count._all, amount: g._sum.amount || 0 }]));
  const needAction = ["unmatched", "amount_mismatch", "late", "duplicate"].reduce((s, k) => s + (txn[k]?.count || 0), 0);
  if (needAction) mismatches.push(`${needAction} giao dịch ngân hàng chưa khớp / lệch tiền / về trễ / chuyển trùng cần xử lý`);
  if (vietqrNoBank) mismatches.push(`${vietqrNoBank} thanh toán VietQR thành công không có giao dịch ngân hàng đối ứng`);
  if (stuckIssuing) mismatches.push(`${stuckIssuing} đơn kẹt ở trạng thái đang phát hành vé`);
  const failedJobs = jobGroups.filter((g) => g.status === "failed").reduce((s, g) => s + g._count._all, 0);
  if (failedJobs) mismatches.push(`${failedJobs} job đồng bộ MISA lỗi hết lượt thử`);
  const inv = Object.fromEntries(invoiceGroups.map((g) => [g.status, g._count._all]));
  if (inv.failed) mismatches.push(`${inv.failed} hoá đơn điện tử phát hành lỗi`);
  if (stalePendingInvoices) mismatches.push(`${stalePendingInvoices} hoá đơn chờ MISA quá 1 giờ`);
  if (inv.needs_adjustment) mismatches.push(`${inv.needs_adjustment} hoá đơn cần lập điều chỉnh/thay thế do hoàn/huỷ`);

  return {
    ...summary,
    bank: txn,
    misa: {
      jobs: jobGroups.map((g) => ({ kind: g.kind, status: g.status, count: g._count._all })),
      invoices: inv,
    },
    mismatches,
    balanced: mismatches.length === 0,
  };
}
