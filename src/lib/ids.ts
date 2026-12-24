import { randomBytes } from "crypto";

export function orderCode() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `OD${ymd}${randomBytes(3).toString("hex").toUpperCase()}`;
}

export function ticketCode() {
  return `TK${randomBytes(6).toString("hex").toUpperCase()}`;
}

export function invoiceNumber() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `INV${ymd}${randomBytes(2).toString("hex").toUpperCase()}`;
}

export function customerCode() {
  return `KH${randomBytes(3).toString("hex").toUpperCase()}`;
}
