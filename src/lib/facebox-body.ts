import { NextRequest } from "next/server";

/** OEM hay bọc field trong `info` / `Info` / `data`. */
function flattenFacePayload(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...raw };
  for (const nestKey of ["info", "Info", "data", "Data", "body", "Body"]) {
    const nested = raw[nestKey];
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      Object.assign(out, nested as Record<string, unknown>);
    }
  }
  // Đôi khi DeviceID nằm string JSON trong field Info
  for (const nestKey of ["info", "Info"]) {
    const nested = raw[nestKey];
    if (typeof nested === "string" && nested.trimStart().startsWith("{")) {
      try {
        Object.assign(out, JSON.parse(nested) as Record<string, unknown>);
      } catch {
        /* ignore */
      }
    }
  }
  return out;
}

/**
 * FaceBox OEM gửi JSON, x-www-form-urlencoded hoặc multipart.
 * `req.json()` fail → body rỗng → 400 "Thiếu DeviceID/SanpPic".
 */
export async function parseFaceBoxBody(
  req: NextRequest,
): Promise<Record<string, unknown>> {
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  let parsed: Record<string, unknown> = {};

  if (ct.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (form) {
      for (const [key, value] of form.entries()) {
        if (typeof value === "string") {
          parsed[key] = value;
          continue;
        }
        // File → base64 (ảnh stranger)
        const buf = Buffer.from(await value.arrayBuffer());
        parsed[key] = buf.toString("base64");
        if (!parsed.SanpPic && !parsed.SnapPic && !parsed.imageFaceBase64) {
          parsed.SanpPic = parsed[key];
        }
      }
    }
  } else {
    const raw = await req.text().catch(() => "");
    if (raw) {
      if (raw.trimStart().startsWith("{") || raw.trimStart().startsWith("[")) {
        try {
          const json = JSON.parse(raw) as unknown;
          if (json && typeof json === "object" && !Array.isArray(json)) {
            parsed = json as Record<string, unknown>;
          }
        } catch {
          /* fall through */
        }
      }
      if (!Object.keys(parsed).length) {
        const params = new URLSearchParams(raw);
        for (const [k, v] of params.entries()) parsed[k] = v;
      }
    }
  }

  parsed.__contentType = ct || "(empty)";
  return flattenFacePayload(parsed);
}

/** Lấy ảnh base64 từ các tên field OEM hay gặp. */
export function pickFacePic(payload: Record<string, unknown>): string | undefined {
  const keys = [
    "SanpPic",
    "SnapPic",
    "imageFaceBase64",
    "FacePic",
    "Pic",
    "pic",
    "Image",
    "image",
    "photo",
    "Photo",
    "strangerPic",
    "StrangerPic",
  ];
  for (const k of keys) {
    const v = payload[k];
    if (typeof v === "string" && v.trim()) return v;
  }
  return undefined;
}

/** Số thẻ FaceBox gửi khi quẹt RFID / Wiegand. */
export function pickCardCodes(payload: Record<string, unknown>): string[] {
  const keys = [
    "MjCardNo",
    "mjCardNo",
    "CardNum",
    "cardNum",
    "CardNo",
    "cardNo",
    "cardCode",
    "CardCode",
    "uRFIdCardNum",
    "RFIdCardNum",
    "RFIDCardNum",
    "ICCardNum",
    "icCardNum",
    "ICCardNo",
    "ICCard",
    "WGCard",
    "WgCardID",
    "AccessCardNumber",
  ];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const k of keys) {
    const v = payload[k];
    if (v == null) continue;
    const t = String(v).trim();
    if (!t || t === "0" || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

export function summarizeFacePayload(payload: Record<string, unknown>) {
  const keys = Object.keys(payload).filter((k) => !k.startsWith("__"));
  const deviceId = payload.DeviceID ?? payload.deviceId ?? payload.deviceID;
  const pic = pickFacePic(payload);
  return {
    keys,
    contentType: payload.__contentType ?? null,
    deviceId: deviceId == null ? null : String(deviceId),
    picLen: pic?.length ?? 0,
    cardCodes: pickCardCodes(payload),
  };
}
