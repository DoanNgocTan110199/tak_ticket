# Quy trình cấp 3 — P01 đến P11

Mỗi nhóm: mục tiêu, vai trò, bước, dữ liệu, ngoại lệ, nghiệm thu.

## P01 — Quản trị hệ thống

**Mục tiêu:** Khởi tạo địa điểm, tài khoản, vai trò, phân quyền, audit.

| Bước | Vai trò | Vào | Ra |
|---|---|---|---|
| Tạo Site | admin | name, timezone | Site.active |
| Tạo User | admin | username, password, role, siteId | User |
| Đăng nhập | mọi user | username, password | cookie phiên |
| Ghi audit | hệ thống | mutation | AuditLog |

**Ngoại lệ:** Sai mật khẩu; tài khoản inactive; thiếu quyền.

**Acceptance:** Admin tạo được site + user cashier; cashier không vào được màn thiết bị; mọi tạo user có audit.

## P02 — Sản phẩm vé

**Mục tiêu:** Loại vé, giá, combo, voucher, thời hạn, điều kiện, sức chứa.

| Bước | Vai trò | Vào | Ra |
|---|---|---|---|
| Tạo sản phẩm | admin | code, kind, price, maxUses, validDays, allowReentry, capacity, allowedGateIds | TicketProduct |
| Giá theo kênh | admin | PriceRule | giá hiệu lực |
| Voucher | admin | code, type, value, hạn | Voucher |

**Acceptance:** POS lấy đúng giá sản phẩm; voucher hết hạn bị từ chối; sản phẩm inactive không bán được.

## P03 — Đặt vé

**Mục tiêu:** Tiếp nhận từ POS / website / kiosk / đại lý; tạo đơn.

| Bước | Vai trò | Vào | Ra |
|---|---|---|---|
| Chọn sản phẩm, số lượng, ngày | cashier/agent/customer | productId, qty, useDate | draft Order + hold |
| Áp voucher | người mua | code | giảm giá |
| Chốt đơn | hệ thống | — | pending_payment |

**Ngoại lệ:** Hết tồn; hold hết hạn; đại lý quá hạn mức.

**Acceptance:** Hai đơn cùng lúc không vượt capacity; hold hết hạn nhả tồn.

## P04 — Thanh toán

| Bước | Vai trò | Vào | Ra |
|---|---|---|---|
| Chọn PTTT | cashier/customer/agent | cash / pos / qr / agent_credit | Payment.pending |
| Kết quả | cổng / cashier | success/fail | Payment.status |
| Đủ điều kiện | hệ thống | success hoặc credit duyệt | Order.paid |

**Acceptance:** Fail không phát hành vé; agent_credit trừ hạn mức.

## P05 — Phát hành Ticket

| Bước | Hệ thống | Ra |
|---|---|---|
| Sinh Ticket ID / QR | sau Order.paid | Ticket.issued, unique ticketCode |
| Gửi / in | Email/SMS adapter hoặc POS print | NotificationLog / phiếu in |

**Acceptance:** Mỗi vé một mã; in/xem QR được; gửi log notification.

## P06 — Soát vé

Xem SRS mục 4. Credential chính: QR `ticketCode`. FaceBox/thẻ: hội viên map sang ticket/pass nếu có.

**Acceptance:** Hợp lệ mở cổng; lần hai Deny; hai cổng song song một Allow.

## P07 — Khách hàng / hội viên

Hồ sơ Customer, mã hội viên, lịch sử mua và lượt vào. FaceBox enroll mặt hội viên (tuỳ site) — server vẫn quyết định mở cửa.

**Acceptance:** Tra được lịch sử theo SĐT/mã; hội viên inactive bị Deny.

## P08 — Đại lý

Đăng ký → duyệt → cấp hạn mức và chiết khấu → bán → công nợ.

**Acceptance:** Pending không bán; vượt creditLimit bị chặn; báo cáo công nợ theo đại lý.

## P09 — Hoàn / hủy / đổi

- Hủy đơn chưa phát hành: nhả hold, Order.cancelled.
- Hoàn vé chưa dùng (hoặc theo chính sách): khóa Ticket.cancelled, Payment.refunded, cổng Deny ngay.
- Đổi: vô hiệu vé cũ `exchanged`, tính chênh lệch, thu/hoàn, phát hành vé mới.

**Acceptance:** Vé hoàn bị cổng từ chối; đổi xong vé cũ Deny, vé mới Allow.

## P10 — Báo cáo và đối soát

Tổng hợp: đơn, thanh toán thành công, vé phát hành, lượt Allow, doanh thu, công nợ đại lý, hoàn tiền.

Công thức: `sum(Payment.success) - sum(Payment.refunded) = doanh thu thuần`. `count(Ticket issued) >= count(Usage Allow)` (vé nhiều lượt: usedCount).

**Acceptance:** Màn báo cáo khớp số liệu seed/demo trong ngày.

## P11 — Cổng, làn và thiết bị

**Mô hình:** Site → Gate → Lane (entry/exit, pedestrian/turnstile/door) → FaceBox và/hoặc Controller (reader, door).

| Hạng mục | Chi tiết |
|---|---|
| FaceBox | IP, port, user/pass, deviceId webhook; map DeviceID → làn; last-seen |
| Controller | TAK.01 / VHB.01; heartbeat; reconnect; Open/Close theo reader |
| Mở tay | POST `/api/lane/barrier` — operator/tech/admin, ghi audit |
| Simulate | `SIMULATE_DEVICES=true` — không TCP, opener luôn OK |
| Offline | cache vé, queue sự kiện, conflict policy |

Webhook FaceBox **không** tự mở cửa. Payload → map làn → `validateTicket` → nếu Allow thì `openBarrier`.

**Acceptance:** 1 cổng 2 làn cấu hình được; simulate mở/đóng; FaceBox DeviceID map đúng làn; webhook Allow mới mở barrier.
