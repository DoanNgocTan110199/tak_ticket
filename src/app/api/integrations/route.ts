import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { paymentConfig } from "@/integrations/bank-webhook";
import { misaStatus } from "@/integrations/misa/config";
import { ok } from "@/lib/json";

/** Tổng quan tích hợp: cấu hình (không lộ khoá), giao dịch ngân hàng, job đồng bộ MISA. */
export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "cashier"], "bank.view");
  if (error) return error;
  const sp = req.nextUrl.searchParams;
  const txnStatus = sp.get("txnStatus") || undefined;
  const jobStatus = sp.get("jobStatus") || undefined;

  const pc = await paymentConfig();
  const [transactions, jobs, txnCounts, jobCounts, pendingPayments] = await Promise.all([
    prisma.bankTransaction.findMany({
      where: txnStatus ? { status: txnStatus } : {},
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { payment: { select: { id: true, order: { select: { id: true, code: true, status: true } } } } },
    }),
    prisma.integrationJob.findMany({
      where: jobStatus ? { status: jobStatus } : {},
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        kind: true,
        orderId: true,
        refId: true,
        status: true,
        attempts: true,
        maxAttempts: true,
        nextAttemptAt: true,
        externalId: true,
        lastError: true,
        createdAt: true,
        doneAt: true,
      },
    }),
    prisma.bankTransaction.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.integrationJob.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.payment.count({ where: { method: "vietqr", status: "pending" } }),
  ]);

  const orderIds = [...new Set(jobs.map((j) => j.orderId).filter((x): x is string => !!x))];
  const orders = await prisma.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, code: true } });
  const codeById = new Map(orders.map((o) => [o.id, o.code]));

  return ok({
    ok: true,
    config: {
      payment: {
        bankName: pc.bankName,
        bankBin: pc.bankBin,
        accountNo: pc.accountNo,
        accountName: pc.accountName,
        ttlMin: pc.ttlMin,
        simulateAllowed: pc.simulateAllowed,
        configured: pc.configured,
        sepay: !!pc.sepayApiKey,
        casso: !!pc.cassoSecureToken,
      },
      misa: await misaStatus(),
    },
    counts: {
      transactions: Object.fromEntries(txnCounts.map((c) => [c.status, c._count._all])),
      jobs: Object.fromEntries(jobCounts.map((c) => [c.status, c._count._all])),
      pendingPayments,
    },
    transactions: transactions.map((t) => ({
      id: t.id,
      provider: t.provider,
      externalId: t.externalId,
      accountNo: t.accountNo,
      amount: t.amount,
      content: t.content,
      transactedAt: t.transactedAt,
      status: t.status,
      note: t.note,
      order: t.payment?.order ?? null,
    })),
    jobs: jobs.map((j) => ({ ...j, orderCode: j.orderId ? (codeById.get(j.orderId) ?? null) : null })),
  });
}
