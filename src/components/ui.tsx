"use client";

import {
  CheckCircle,
  Clock,
  Info,
  MinusCircle,
  WarningCircle,
  XCircle,
} from "@phosphor-icons/react";
import { useId } from "react";

type Tone = "success" | "warn" | "danger" | "info" | "neutral";

const TONE_ICON = {
  success: CheckCircle,
  warn: Clock,
  danger: XCircle,
  info: Info,
  neutral: MinusCircle,
} as const;

/** Trạng thái dùng chung cho đơn / vé / đại lý / thiết bị / kết quả soát vé. */
const STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Nháp", tone: "neutral" },
  pending_payment: { label: "Chờ thanh toán", tone: "warn" },
  paid: { label: "Đã thanh toán", tone: "info" },
  issued: { label: "Đã phát hành", tone: "success" },
  partial: { label: "Dùng một phần", tone: "info" },
  used: { label: "Đã dùng", tone: "neutral" },
  expired: { label: "Hết hạn", tone: "warn" },
  cancelled: { label: "Đã hủy", tone: "danger" },
  refunded: { label: "Đã hoàn", tone: "neutral" },
  exchanged: { label: "Đã đổi", tone: "neutral" },
  pending: { label: "Chờ duyệt", tone: "warn" },
  approved: { label: "Đã duyệt", tone: "success" },
  suspended: { label: "Tạm khóa", tone: "danger" },
  Allow: { label: "Cho phép", tone: "success" },
  Deny: { label: "Từ chối", tone: "danger" },
  issuing: { label: "Đang phát hành", tone: "info" },
  success: { label: "Thành công", tone: "success" },
  failed: { label: "Lỗi", tone: "danger" },
  running: { label: "Đang chạy", tone: "info" },
  matched: { label: "Đã khớp", tone: "success" },
  unmatched: { label: "Chưa khớp", tone: "warn" },
  amount_mismatch: { label: "Lệch số tiền", tone: "danger" },
  late: { label: "Về trễ", tone: "warn" },
  duplicate: { label: "Chuyển trùng", tone: "danger" },
  ignored: { label: "Bỏ qua", tone: "neutral" },
  needs_adjustment: { label: "Cần điều chỉnh", tone: "warn" },
  adjusted: { label: "Đã điều chỉnh", tone: "neutral" },
};

/** `label` ghi đè nhãn khi cùng một mã trạng thái mang nghĩa khác (vd pending = "Đang chờ" với job). */
export function StatusBadge({ value, label }: { value: unknown; label?: string }) {
  const key = String(value ?? "");
  const s = STATUS[key] ?? { label: key || "—", tone: "neutral" as Tone };
  const Icon = TONE_ICON[s.tone];
  return (
    <span className={`badge badge-${s.tone}`}>
      <Icon size={14} weight="fill" aria-hidden="true" />
      {label ?? s.label}
    </span>
  );
}

const DENY_REASON: Record<string, string> = {
  not_found: "Không tìm thấy vé",
  already_used: "Vé đã được sử dụng",
  expired: "Vé hết hạn",
  not_yet_valid: "Vé chưa đến ngày dùng",
  cancelled: "Vé đã hủy",
  refunded: "Vé đã hoàn",
  exchanged: "Vé đã đổi",
  wrong_lane: "Sai làn / sai cổng",
  wrong_gate: "Sai cổng",
  unknown_credential: "Không nhận diện được thẻ/mã",
  open_failed: "Không mở được barrier",
  deduped: "Quét trùng, bỏ qua",
  max_uses: "Hết lượt sử dụng",
};

export function reasonLabel(reason?: string | null) {
  if (!reason) return "";
  return DENY_REASON[reason] ?? reason;
}

export function Notice({
  kind = "info",
  children,
  id,
}: {
  kind?: "success" | "error" | "info" | "warn";
  children: React.ReactNode;
  id?: string;
}) {
  const Icon = kind === "error" ? XCircle : kind === "success" ? CheckCircle : kind === "warn" ? WarningCircle : Info;
  return (
    <div id={id} className={`notice notice-${kind}`} role={kind === "error" ? "alert" : "status"}>
      <Icon size={18} weight="fill" aria-hidden="true" className="shrink-0 mt-px" />
      <div>{children}</div>
    </div>
  );
}

type BaseField = { label: string; hint?: string; error?: string | null; className?: string };

export function TextField({
  label,
  hint,
  error,
  className,
  id,
  suffix,
  ...rest
}: BaseField & { suffix?: string } & React.ComponentProps<"input">) {
  const auto = useId();
  const fid = id ?? auto;
  const hid = `${fid}-hint`;
  const eid = `${fid}-err`;
  const input = (
    <input
      id={fid}
      className="field"
      aria-invalid={error ? true : undefined}
      aria-describedby={[hint ? hid : "", error ? eid : ""].filter(Boolean).join(" ") || undefined}
      {...rest}
    />
  );
  return (
    <div className={className}>
      <label className="label" htmlFor={fid} data-required={rest.required ? "true" : undefined}>
        {label}
      </label>
      {suffix ? (
        <div className="input-group">
          {input}
          <span className="input-addon" aria-hidden="true">
            {suffix}
          </span>
        </div>
      ) : (
        input
      )}
      {hint ? (
        <div id={hid} className="hint">
          {hint}
        </div>
      ) : null}
      {error ? (
        <div id={eid} className="error-text">
          {error}
        </div>
      ) : null}
    </div>
  );
}

export function SelectField({
  label,
  hint,
  error,
  className,
  id,
  children,
  ...rest
}: BaseField & React.SelectHTMLAttributes<HTMLSelectElement>) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className={className}>
      <label className="label" htmlFor={fid} data-required={rest.required ? "true" : undefined}>
        {label}
      </label>
      <select id={fid} className="field" aria-invalid={error ? true : undefined} {...rest}>
        {children}
      </select>
      {hint ? <div className="hint">{hint}</div> : null}
      {error ? <div className="error-text">{error}</div> : null}
    </div>
  );
}

/** Thẻ form: tiêu đề + mô tả, thân chia mục, thanh hành động cố định đáy thẻ. */
export function FormCard({
  title,
  description,
  icon,
  onSubmit,
  actions,
  children,
  ariaLabel,
  showRequiredNote = true,
}: {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  actions: React.ReactNode;
  children: React.ReactNode;
  ariaLabel?: string;
  showRequiredNote?: boolean;
}) {
  return (
    <form className="form-card" onSubmit={onSubmit} aria-label={ariaLabel ?? title}>
      <header className="form-head">
        <h2 className="flex items-center gap-2">
          {icon}
          {title}
        </h2>
        {description ? <p className="muted">{description}</p> : null}
      </header>
      <div className="form-body">{children}</div>
      <footer className="form-foot">
        {showRequiredNote ? (
          <span className="hint" style={{ marginTop: 0 }}>
            <span className="req-mark" aria-hidden="true">
              *
            </span>{" "}
            Trường bắt buộc
          </span>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap gap-2">{actions}</div>
      </footer>
    </form>
  );
}

/** Nhóm các trường liên quan trong form (fieldset + legend, lưới tự co giãn). */
export function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="form-section">
      <legend>{title}</legend>
      {description ? <p className="hint form-section-desc">{description}</p> : null}
      <div className="field-grid">{children}</div>
    </fieldset>
  );
}

/** Nút có trạng thái đang xử lý (tránh bấm đúp, có phản hồi). */
export function Button({
  variant = "default",
  size,
  loading,
  icon,
  children,
  className = "",
  disabled,
  ...rest
}: {
  variant?: "default" | "primary" | "danger" | "ghost";
  size?: "sm" | "lg";
  loading?: boolean;
  icon?: React.ReactNode;
  children?: React.ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = [
    "btn",
    variant === "primary" ? "btn-primary" : variant === "danger" ? "btn-danger" : variant === "ghost" ? "btn-ghost" : "",
    size === "sm" ? "btn-sm" : size === "lg" ? "btn-lg" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <button className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <span className="spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

export function PageHeader({
  title,
  subtitle,
  icon,
  actions,
}: {
  title: string;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
      <div>
        <h1 className="flex items-center gap-2">
          {icon}
          {title}
        </h1>
        {subtitle ? <p className="muted mt-1">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

/** Bảng có vùng cuộn ngang (mobile), focus được bằng bàn phím. */
export function DataTable({
  label,
  head,
  children,
  empty,
  isEmpty,
}: {
  label: string;
  head: React.ReactNode;
  children: React.ReactNode;
  empty?: string;
  isEmpty?: boolean;
}) {
  return (
    <div className="card p-0" style={{ padding: 0 }}>
      <div className="table-wrap" role="region" aria-label={label} tabIndex={0}>
        <table className="table">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr>{head}</tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
        {isEmpty ? <div className="empty">{empty ?? "Chưa có dữ liệu"}</div> : null}
      </div>
    </div>
  );
}

/** Ảnh QR là data URL — không dùng next/image. */
export function QrImage({ src, size = 176, label = "Mã QR vé" }: { src: string; size?: number; label?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={label} width={size} height={size} className="rounded-lg bg-white p-2" style={{ width: size, height: size }} />
  );
}

export function Stat({ label, value, icon }: { label: string; value: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="card">
      <div className="stat-label">
        {icon}
        {label}
      </div>
      <div className="stat-value">{value}</div>
    </div>
  );
}

/** Gọi API JSON; không throw, luôn trả { ok, error?, ...data }. */
export async function api<T = Record<string, unknown>>(
  url: string,
  init?: { method?: string; body?: unknown },
): Promise<T & { ok?: boolean; error?: string }> {
  try {
    const res = await fetch(url, {
      method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
      headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    if (!res.ok && !data.error) return { ...data, ok: false, error: `Lỗi ${res.status}` };
    return data;
  } catch {
    return { ok: false, error: "Không kết nối được máy chủ" } as T & { ok?: boolean; error?: string };
  }
}
