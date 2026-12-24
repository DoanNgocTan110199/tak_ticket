"use client";

import { useEffect } from "react";

/** Đăng ký service worker chỉ khi secure context (HTTPS/localhost); HTTP LAN thì bỏ qua êm. */
export function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (!window.isSecureContext) return;
    navigator.serviceWorker.register("/sw.js").catch(() => null);
  }, []);
  return null;
}
