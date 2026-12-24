"use client";

/** Mẫu B Emerald Venue — thành phần dùng chung 4 bề mặt bán vé (chốt 24/12/2026). */

export type EmProduct = {
  id: string;
  name: string;
  code?: string;
  kind?: string;
  price: number;
  maxUses?: number;
  validDays?: number;
};

export function kindLabel(p: EmProduct): string {
  const parts: string[] = [];
  if (p.kind === "combo") parts.push("Combo");
  else if (p.kind === "multi") parts.push("Vé nhiều lượt");
  else if (p.kind === "pass") parts.push("Vé kỳ hạn");
  else parts.push("Vé vào cổng");
  if (p.maxUses && p.maxUses > 1) parts.push(`${p.maxUses} lượt`);
  if (p.validDays && p.validDays > 1) parts.push(`hiệu lực ${p.validDays} ngày`);
  return parts.join(" · ");
}

/** Cảnh minh họa vòng quay/đồi xanh — thay bằng ảnh thật của điểm đến khi có. */
export function EmeraldScene() {
  return (
    <svg className="em-scene" viewBox="0 0 900 170" preserveAspectRatio="none" aria-hidden="true" role="presentation">
      <circle cx="790" cy="34" r="26" fill="#f2c14e" opacity=".95" />
      <g stroke="rgba(255,255,255,.85)" strokeWidth="3" fill="none">
        <circle cx="150" cy="78" r="52" />
        <circle cx="150" cy="78" r="6" fill="#f2c14e" />
        <path d="M150 26v104M98 78h104M113 41l74 74M187 41l-74 74M150 130l-34 40M150 130l34 40" />
      </g>
      <g fill="#f2c14e">
        <circle cx="150" cy="24" r="7" /><circle cx="204" cy="78" r="7" />
        <circle cx="150" cy="132" r="7" /><circle cx="96" cy="78" r="7" />
      </g>
      <path d="M0 132 Q180 92 360 126 T720 118 T900 128 V170 H0Z" fill="#0b5c43" />
      <path d="M0 150 Q240 116 480 144 T900 142 V170 H0Z" fill="#083b2a" />
      <g fill="#35b58a">
        <path d="M560 128l16-42 16 42z" /><path d="M606 134l13-34 13 34z" /><path d="M330 136l14-38 14 38z" />
      </g>
      <g fill="#fff" opacity=".9">
        <circle cx="420" cy="42" r="3" /><circle cx="500" cy="28" r="2.5" />
        <circle cx="660" cy="48" r="3" /><circle cx="300" cy="30" r="2.5" />
      </g>
    </svg>
  );
}

export function QtyControl({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
}) {
  return (
    <div className="em-qty">
      <button type="button" className="em-minus" aria-label={`Giảm số lượng ${label}`} onClick={() => onChange(Math.max(0, value - 1))}>
        −
      </button>
      <b style={{ minWidth: 22, textAlign: "center" }} aria-live="polite">{value}</b>
      <button type="button" className="em-plus" aria-label={`Tăng số lượng ${label}`} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}
