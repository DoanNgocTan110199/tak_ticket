/* TAK Ticket PWA service worker.
   Chỉ đăng ký ở secure context (HTTPS hoặc localhost). HTTP qua IP LAN không
   phải secure context nên trình duyệt sẽ không cho đăng ký — app vẫn chạy
   bình thường, chỉ không có cache offline/cài đặt đầy đủ. */
const CACHE = "tak-ticket-v1";
const CORE = ["/my-tickets", "/shop", "/icon.svg", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()).catch(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Không cache API: vé/đơn/trạng thái thanh toán phải luôn tươi.
  if (url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => null);
          return res;
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match("/my-tickets"))),
    );
    return;
  }
  event.respondWith(
    caches.match(request).then((hit) => hit || fetch(request).then((res) => {
      if (res.ok && url.origin === self.location.origin) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => null);
      }
      return res;
    })),
  );
});
