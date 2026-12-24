import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { listSettingsForUi, saveSettings } from "@/lib/app-settings";
import { SETTING_BY_KEY } from "@/lib/app-settings-defs";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** Danh sách tham số hệ thống (bí mật chỉ cho biết đã nhập hay chưa). */
export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin"], "integration.manage");
  if (error) return error;
  return ok({ ok: true, items: await listSettingsForUi() });
}

/** Body: { values: { KEY: "giá trị" | null } } — null = xoá giá trị đã lưu (về .env/mặc định). */
export async function PUT(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "integration.manage");
  if (error) return error;
  const body = await readJson(req);
  const values = body.values as Record<string, unknown> | undefined;
  if (!values || typeof values !== "object") return fail("Thiếu values");

  const patch: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v !== null && typeof v !== "string" && typeof v !== "number") return fail(`Giá trị không hợp lệ: ${k}`);
    patch[k] = v === null ? null : String(v);
  }
  const res = await saveSettings(patch, actor?.username);
  if (!res.ok) return fail(res.error);
  await writeAudit({
    actor,
    action: "update_settings",
    entity: "AppSetting",
    ip: clientIp(req),
    // Không ghi giá trị; chỉ tên tham số đã đổi
    detail: { changed: res.changed, secrets: res.changed.filter((k) => SETTING_BY_KEY.get(k)?.kind === "secret") },
  });
  return ok({ ok: true, changed: res.changed, items: await listSettingsForUi() });
}
