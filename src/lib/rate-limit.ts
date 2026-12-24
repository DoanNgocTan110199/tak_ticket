const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit = Number(process.env.RATE_LIMIT_PER_MIN || 120)) {
  const now = Date.now();
  const windowMs = 60_000;
  const cur = buckets.get(key);
  if (!cur || cur.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true as const };
  }
  cur.count += 1;
  if (cur.count > limit) return { ok: false as const, retryAfterMs: cur.resetAt - now };
  return { ok: true as const };
}

export function rateKey(req: Request, suffix: string) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  return `${ip}:${suffix}`;
}
