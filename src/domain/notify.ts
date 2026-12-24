import { prisma } from "@/lib/db";

export type NotifyInput = {
  channel: "sms" | "email";
  to: string;
  subject?: string;
  body: string;
  relatedType?: string;
  relatedId?: string;
};

export async function sendNotification(input: NotifyInput) {
  const provider = process.env.NOTIFY_PROVIDER || "log";
  const status = provider === "log" ? "logged" : "queued";
  const row = await prisma.notificationLog.create({
    data: {
      channel: input.channel,
      toAddr: input.to,
      subject: input.subject ?? null,
      body: input.body,
      status,
      relatedType: input.relatedType ?? null,
      relatedId: input.relatedId ?? null,
    },
  });
  console.info(`[notify:${provider}] ${input.channel} → ${input.to} ${input.subject || ""}`);
  return row;
}

export async function notifyTicketsIssued(input: {
  toEmail?: string | null;
  toPhone?: string | null;
  orderCode: string;
  ticketCodes: string[];
}) {
  const body = `Don ${input.orderCode}. Ve: ${input.ticketCodes.join(", ")}`;
  if (input.toEmail) {
    await sendNotification({
      channel: "email",
      to: input.toEmail,
      subject: `Ve dien tu ${input.orderCode}`,
      body,
      relatedType: "Order",
      relatedId: input.orderCode,
    });
  }
  if (input.toPhone) {
    await sendNotification({
      channel: "sms",
      to: input.toPhone,
      body,
      relatedType: "Order",
      relatedId: input.orderCode,
    });
  }
}
