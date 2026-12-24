import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { afterDeviceMutation } from "@/devices/tag-reader/service";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "tech"], "settings.manage");
  if (error) return error;
  const items = await prisma.stationSetting.findMany();
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "tech"], "settings.manage");
  if (error) return error;
  const body = await readJson(req);
  const key = String(body.key || "").trim();
  if (!key) return fail("key bắt buộc");
  const item = await prisma.stationSetting.upsert({
    where: { key },
    create: { key, value: String(body.value ?? "") },
    update: { value: String(body.value ?? "") },
  });
  if (key === "simulateDevices") await afterDeviceMutation();
  return ok({ ok: true, item });
}
