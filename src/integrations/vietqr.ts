/**
 * VietQR (chuẩn NAPAS 247, theo EMVCo Merchant-Presented QR).
 * Sinh chuỗi payload để mọi app ngân hàng quét và tự điền: ngân hàng, số TK, số tiền, nội dung.
 */

function tlv(id: string, value: string) {
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) — trường 63 của EMVCo. */
export function crc16ccitt(input: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(input, "utf8")) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Nội dung CK chỉ giữ chữ không dấu, số và khoảng trắng; nhiều ngân hàng giới hạn ~25 ký tự. */
export function sanitizeTransferContent(s: string, max = 25) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9 ]/g, "")
    .slice(0, max);
}

export function buildVietQrPayload(input: {
  bankBin: string;
  accountNo: string;
  amount?: number;
  content?: string;
}): string {
  const merchant =
    tlv("00", "A000000727") +
    tlv("01", tlv("00", input.bankBin) + tlv("01", input.accountNo)) +
    tlv("02", "QRIBFTTA");
  const amount = input.amount && input.amount > 0 ? Math.round(input.amount) : 0;
  const content = input.content ? sanitizeTransferContent(input.content) : "";
  const body =
    tlv("00", "01") +
    tlv("01", amount ? "12" : "11") +
    tlv("38", merchant) +
    tlv("53", "704") +
    (amount ? tlv("54", String(amount)) : "") +
    tlv("58", "VN") +
    (content ? tlv("62", tlv("08", content)) : "") +
    "6304";
  return body + crc16ccitt(body);
}

/** Đọc ngược payload (dùng cho test / kiểm tra QR in ra). */
export function parseTlv(payload: string): Record<string, string> {
  const out: Record<string, string> = {};
  let i = 0;
  while (i + 4 <= payload.length) {
    const id = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    out[id] = payload.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
}
