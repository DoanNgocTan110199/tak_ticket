/** Last-seen FaceBox theo DeviceID / DB id. In-memory, reset khi restart process. */

const lastSeen = new Map<string, number>();

function keyOf(raw: string): string {
  return raw.trim();
}

export function markFaceBoxSeen(deviceId?: string | null) {
  const id = deviceId ? keyOf(deviceId) : "";
  if (!id) return;
  lastSeen.set(id, Date.now());
}

export function markFaceBoxSeenFromPayload(payload: Record<string, unknown>) {
  const raw = payload.DeviceID ?? payload.deviceId ?? payload.deviceID;
  if (raw != null) markFaceBoxSeen(String(raw));
}

export function getFaceBoxLastSeen(ids: Array<string | null | undefined>): number | null {
  let latest: number | null = null;
  for (const raw of ids) {
    const id = raw ? keyOf(raw) : "";
    if (!id) continue;
    const at = lastSeen.get(id);
    if (at != null && (latest == null || at > latest)) latest = at;
  }
  return latest;
}

export async function markFaceBoxSeenFromRequest(req: Request) {
  const url = new URL(req.url);
  const fromQuery =
    url.searchParams.get("DeviceID") ||
    url.searchParams.get("deviceId") ||
    url.searchParams.get("deviceID");
  if (fromQuery) markFaceBoxSeen(fromQuery);

  if (req.method === "GET" || req.method === "HEAD") return;

  try {
    const ct = (req.headers.get("content-type") || "").toLowerCase();
    if (ct.includes("application/json")) {
      const body = (await req.clone().json().catch(() => null)) as Record<string, unknown> | null;
      if (body) markFaceBoxSeenFromPayload(body);
      return;
    }
    if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) {
      const form = await req.clone().formData().catch(() => null);
      if (!form) return;
      const id = form.get("DeviceID") || form.get("deviceId") || form.get("deviceID");
      if (typeof id === "string") markFaceBoxSeen(id);
    }
  } catch {
    /* heartbeat vẫn ACK kể cả body lạ */
  }
}
