import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { SETTING_BY_KEY, SETTING_DEFS, validateSetting, type SettingDef } from "@/lib/app-settings-defs";

export type SettingSource = "db" | "env" | "default";
export type ResolvedSettings = Record<string, { value: string; source: SettingSource }>;

const ENC_PREFIX = "enc:v1:";
const CACHE_MS = 5000;
const g = globalThis as unknown as { __takSettings?: { at: number; data: ResolvedSettings } };

// Khoá mã hoá bí mật lấy từ STATION_UI_SECRET (vẫn nằm ở .env vì là hạ tầng)
const encKey = () => createHash("sha256").update(process.env.STATION_UI_SECRET || "tak-ticket-dev-secret").digest();

function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", encKey(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ENC_PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}

function decrypt(stored: string): string | null {
  if (!stored.startsWith(ENC_PREFIX)) return stored;
  try {
    const buf = Buffer.from(stored.slice(ENC_PREFIX.length), "base64");
    const d = createDecipheriv("aes-256-gcm", encKey(), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null; // đổi STATION_UI_SECRET → không giải mã được, coi như chưa nhập
  }
}

export function invalidateSettings() {
  g.__takSettings = undefined;
}

async function loadResolved(): Promise<ResolvedSettings> {
  const now = Date.now();
  if (g.__takSettings && now - g.__takSettings.at < CACHE_MS) return g.__takSettings.data;
  const rows = await prisma.appSetting.findMany();
  const stored = new Map(rows.map((r) => [r.key, r.value]));
  const data: ResolvedSettings = {};
  for (const def of SETTING_DEFS) {
    const raw = stored.get(def.key);
    const dbValue = raw != null ? (def.kind === "secret" ? decrypt(raw) : raw) : null;
    const envValue = process.env[def.key]?.trim();
    if (dbValue != null) data[def.key] = { value: dbValue, source: "db" };
    else if (envValue) data[def.key] = { value: envValue, source: "env" };
    else data[def.key] = { value: def.default, source: "default" };
  }
  g.__takSettings = { at: now, data };
  return data;
}

/** Giá trị hiệu lực của mọi tham số (đã lưu > .env > mặc định). */
export async function getSettings(): Promise<Record<string, string>> {
  const all = await loadResolved();
  return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.value]));
}

export async function getSetting(key: string): Promise<string> {
  return (await loadResolved())[key]?.value ?? SETTING_BY_KEY.get(key)?.default ?? "";
}

export async function getNumberSetting(key: string): Promise<number> {
  const n = Number(await getSetting(key));
  return Number.isFinite(n) ? n : Number(SETTING_BY_KEY.get(key)?.default ?? 0);
}

export type SettingView = SettingDef & { value: string; source: SettingSource; hasValue: boolean };

/** Dữ liệu cho giao diện: bí mật không trả giá trị, chỉ cho biết đã có hay chưa. */
export async function listSettingsForUi(): Promise<SettingView[]> {
  const all = await loadResolved();
  return SETTING_DEFS.map((d) => {
    const r = all[d.key]!;
    const secret = d.kind === "secret";
    return { ...d, value: secret ? "" : r.value, source: r.source, hasValue: r.value !== "" };
  });
}

/**
 * Lưu thay đổi. patch[key] = chuỗi → ghi đè; null → xoá giá trị đã lưu (quay về .env/mặc định).
 * Khoá vắng mặt = giữ nguyên. Trả danh sách khoá đã đổi (không kèm giá trị bí mật).
 */
export async function saveSettings(patch: Record<string, string | null>, updatedBy?: string | null) {
  const errors: string[] = [];
  const writes: { key: string; value: string }[] = [];
  const deletes: string[] = [];

  for (const [key, raw] of Object.entries(patch)) {
    const def = SETTING_BY_KEY.get(key);
    if (!def) {
      errors.push(`Tham số không tồn tại: ${key}`);
      continue;
    }
    if (raw === null) {
      deletes.push(key);
      continue;
    }
    if (def.kind === "secret") {
      const v = String(raw).trim();
      if (!v) continue; // ô bí mật để trống = giữ nguyên
      if (v.length > 500) errors.push(`${def.label}: quá dài`);
      else writes.push({ key, value: encrypt(v) });
      continue;
    }
    const res = validateSetting(def, String(raw));
    if (res.ok) writes.push({ key, value: res.value });
    else errors.push(res.error);
  }
  if (errors.length) return { ok: false as const, error: errors.join("; ") };

  await prisma.$transaction([
    ...writes.map((w) =>
      prisma.appSetting.upsert({
        where: { key: w.key },
        create: { key: w.key, value: w.value, updatedBy: updatedBy ?? null },
        update: { value: w.value, updatedBy: updatedBy ?? null },
      }),
    ),
    prisma.appSetting.deleteMany({ where: { key: { in: deletes } } }),
  ]);
  invalidateSettings();
  return { ok: true as const, changed: [...writes.map((w) => w.key), ...deletes] };
}
