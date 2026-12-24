/**
 * RBAC-1: catalog permission + role hệ thống — nguồn sự thật trong code,
 * seed đồng bộ vào DB (prisma/seed.ts, `npm run db:rbac`).
 * Đoàn duyệt plan xây lại phân quyền 24/12/2026 (RBAC-0 catalog theo plan).
 */

export const PERMISSIONS = [
  ["ticket.sell", "Bán vé (POS/kiosk/đại lý)"],
  ["ticket.view", "Xem vé/QR trong phạm vi"],
  ["ticket.refund.request", "Đề xuất hoàn vé"],
  ["ticket.refund.approve", "Duyệt hoàn vé"],
  ["ticket.exchange", "Đổi vé"],
  ["order.view", "Xem đơn trong phạm vi"],
  ["order.create", "Tạo đơn mua vé (web/POS/kiosk/đại lý)"],
  ["order.cancel", "Hủy đơn"],
  ["payment.collect", "Thu tiền mặt/QR tại quầy"],
  ["payment.confirm_manual", "Xác nhận thanh toán thủ công"],
  ["bank.view", "Xem giao dịch ngân hàng"],
  ["bank.match", "Khớp tay giao dịch ngân hàng"],
  ["product.manage", "Quản lý sản phẩm/giá vé"],
  ["voucher.view", "Xem mã voucher"],
  ["voucher.manage", "Quản lý voucher"],
  ["agent.view", "Xem đại lý"],
  ["agent.credit_manage", "Sửa hạn mức/chiết khấu đại lý"],
  ["customer.view", "Xem khách hàng"],
  ["customer.manage", "Sửa khách hàng"],
  ["customer.delete", "Xóa khách hàng"],
  ["gate.validate", "Soát vé tại cổng"],
  ["gate.manual_open", "Mở barrier thủ công"],
  ["device.view", "Xem cổng/làn/thiết bị"],
  ["device.manage", "Quản lý cổng/làn/thiết bị"],
  ["offline.sync", "Snapshot/đồng bộ offline trạm"],
  ["report.view_site", "Báo cáo theo điểm/quầy/ca"],
  ["report.view_all", "Báo cáo toàn hệ thống/đối soát"],
  ["settings.manage", "Cấu hình hệ thống/trạm"],
  ["site.manage", "Quản lý địa điểm bán vé"],
  ["user.manage", "Quản lý tài khoản"],
  ["role.manage", "Quản lý role/permission"],
  ["audit.view", "Xem nhật ký kiểm toán"],
  ["integration.manage", "Quản lý tích hợp/job (MISA, ngân hàng)"],
  ["shift.open_close", "Mở/đóng ca thu ngân, chốt tiền ca mình"],
  ["approval.request", "Đề xuất việc tiền bạc cần duyệt 2 bước"],
  ["approval.approve", "Duyệt/từ chối đề xuất 2 bước trong phạm vi"],
  ["counter.manage", "Quản lý quầy bán vé"],
  ["station.manage", "Cấp/thu hồi credential trạm cổng"],
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number][0];
export const PERMISSION_KEYS = PERMISSIONS.map(([k]) => k) as PermissionKey[];

export type SystemRole = {
  code: string;
  name: string;
  /** role cũ (User.role) tương ứng để backfill; null = role mới chưa có user cũ */
  legacyRole: string | null;
  permissions: PermissionKey[] | "*";
};

export const SYSTEM_ROLES: SystemRole[] = [
  { code: "admin", name: "Quản trị hệ thống", legacyRole: "admin", permissions: "*" },
  {
    code: "site_manager",
    name: "Quản lý điểm",
    legacyRole: null,
    permissions: [
      "ticket.sell", "ticket.view", "ticket.refund.request", "ticket.refund.approve",
      "ticket.exchange", "order.view", "order.create", "order.cancel", "payment.collect",
      "payment.confirm_manual", "bank.view", "bank.match", "voucher.view",
      "agent.view", "customer.view", "customer.manage", "gate.validate",
      "gate.manual_open", "device.view", "report.view_site", "audit.view", "shift.open_close", "counter.manage",
      "approval.request", "approval.approve",
    ],
  },
  {
    code: "cashier",
    name: "Thu ngân",
    legacyRole: "cashier",
    // RBAC-4 maker-checker: thu ngân chỉ đề xuất việc tiền bạc trên ngưỡng,
    // không tự duyệt/xác nhận thủ công/khớp tay (dưới ngưỡng xử lý trực tiếp
    // qua approval.request theo ngưỡng cấu hình).
    permissions: [
      "ticket.sell", "ticket.view", "ticket.refund.request",
      "ticket.exchange", "order.view", "order.create", "order.cancel", "payment.collect",
      "bank.view", "voucher.view",
      "customer.view", "customer.manage", "device.view", "shift.open_close", "report.view_site",
      "approval.request",
    ],
  },
  {
    code: "operator",
    name: "Soát cổng",
    legacyRole: "operator",
    permissions: ["ticket.view", "gate.validate", "gate.manual_open", "device.view", "offline.sync"],
  },
  {
    code: "accountant",
    name: "Kế toán/Đối soát",
    legacyRole: null,
    permissions: ["order.view", "ticket.view", "bank.view", "report.view_site", "report.view_all", "audit.view", "approval.request"],
  },
  {
    code: "tech",
    name: "Kỹ thuật",
    legacyRole: "tech",
    permissions: [
      "ticket.view", "gate.validate", "gate.manual_open", "device.view", "device.manage",
      "offline.sync", "settings.manage", "audit.view", "station.manage",
    ],
  },
  {
    code: "agent",
    name: "Đại lý",
    legacyRole: "agent",
    permissions: ["ticket.sell", "ticket.view", "order.view", "order.create", "agent.view"],
  },
  {
    code: "customer",
    name: "Khách",
    legacyRole: "customer",
    permissions: ["ticket.view", "order.view", "order.create"],
  },
];

export function rolePermissions(role: SystemRole): PermissionKey[] {
  return role.permissions === "*" ? [...PERMISSION_KEYS] : role.permissions;
}

/** Map role cũ -> role hệ thống; null nếu role cũ không hợp lệ. */
export function systemRoleForLegacy(legacyRole: string): SystemRole | null {
  return SYSTEM_ROLES.find((r) => r.legacyRole === legacyRole) ?? null;
}
