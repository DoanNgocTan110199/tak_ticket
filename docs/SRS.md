# SRS — TAK Ticket

Đặc tả phần mềm. Baseline nghiệm thu. Mọi thay đổi phạm vi cập nhật tài liệu này trước khi sửa code.

## 1. Kiến trúc

- Stack: Next.js (App Router), Prisma, SQLite (máy trạm / dev), TypeScript.
- Trung tâm và máy trạm cổng dùng cùng codebase; máy trạm bật `STATION_MODE=gate`.
- Driver phần cứng tái sử dụng mô hình `x-parking-special`: Gate, Lane, FaceBox CGI, TAK.01 TCP, VHB.01.

```
Kênh (POS/Web/Kiosk/Agent)
        ↓
Order → Payment → Ticket
        ↓
Lane (QR / FaceBox DeviceID) → validate atomic → TAK/VHB open
        ↓
AccessEvent + TicketUsage → Reconciliation
```

## 2. Máy trạng thái

### Order

`draft` → `pending_payment` → `paid` → `issuing` → `issued` → (`cancelled` | `refunded`)

- `draft`: chưa chốt, giữ chỗ tạm (nếu có tồn).
- `pending_payment`: chờ cổng thanh toán / POS.
- `paid`: đủ điều kiện phát hành (tiền về hoặc công nợ duyệt).
- `issuing`: một tiến trình đã giành quyền phát hành (webhook ngân hàng và màn hình thu ngân có thể gọi cùng lúc); kẹt quá 2 phút thì được giành lại.
- `issued`: đã sinh Ticket.
- `cancelled`: hủy khi chưa thu tiền (hoặc hết hạn chờ chuyển khoản).
- `refunded`: huỷ đơn đã thu tiền — tự tạo `RefundRequest` + Payment `refunded` + chứng từ hoàn sang MISA.

### Payment

`pending` → `success` | `failed` | `expired` → (optional) `refunded`

Không phát hành vé nếu payment không `success` (trừ kênh `agent_credit` khi hạn mức còn).

Phương thức: `cash`, `pos`, `vietqr`, `agent_credit`, `simulated` (demo). `confirmedBy` = `webhook` | `simulate` | `manual`.
Khách hàng chỉ được dùng `vietqr` (và `simulated` khi bật demo); đại lý thêm `agent_credit`; chỉ thu ngân/admin được ghi nhận `cash`/`pos`.

### Ticket

`issued` → `partial` → `used` → (`cancelled` | `expired` | `exchanged`)

- `issued`: chưa dùng.
- `partial`: vé nhiều lượt, đã dùng một phần.
- `used`: hết lượt.
- `cancelled`: khóa do hủy/hoàn.
- `expired`: quá hạn.
- `exchanged`: vô hiệu vì đổi vé.

## 3. Quy tắc sản phẩm và giá

- Loại: `single` (1 lượt), `multi` (N lượt), `pass` (khung ngày, ra vào lại nếu `allowReentry`), `combo`.
- Giá niêm yết trên sản phẩm; `PriceRule` ghi đè theo kênh / ngày thường-cuối tuần / khung giờ.
- Voucher: `percent` hoặc `fixed`, kiểm tra hạn dùng, số lần, đơn tối thiểu.
- Tồn / sức chứa: `capacityPerSlot` theo ngày sử dụng. Giữ chỗ `InventoryHold` khi tạo đơn; hết hạn `holdTtlSec` (mặc định 300s) thì nhả; thanh toán thành công chuyển hold thành sold.

## 4. Quy tắc cổng (P06)

| Tình huống | Điều kiện | Hành động |
|---|---|---|
| Vé hợp lệ | Còn hiệu lực, đúng cổng/khu, còn lượt, chưa hủy | Allow, ghi lượt, mở cửa |
| Đã dùng | Vé một lần đã ghi nhận | Deny `already_used` |
| Hết hạn / hủy | Ngoài hạn hoặc cancelled | Deny `expired` / `cancelled` |
| Sai cổng | `allowedGateIds` không chứa cổng này | Deny `wrong_gate` |
| Mã không tồn tại | Không tìm thấy ticketCode | Deny `not_found` |
| Mất kết nối | Không gọi được trung tâm | Offline theo P11: cache vé đã tải; hàng đợi sự kiện |
| Mở cửa thất bại | Vé hợp lệ nhưng TAK lỗi | Ghi `open_failed`, không trừ lượt lần hai nếu retry cùng eventId |

Xác thực dùng transaction SQLite: `UPDATE Ticket SET usedCount = usedCount + 1 WHERE id=? AND usedCount < maxUses AND status IN ('issued','partial')`. Nếu 0 hàng → Deny.

Cửa sổ chống quét trùng: cùng `ticketCode` + `laneId` trong 2500ms → `deduped`, không ghi lượt mới.

## 5. Phân quyền

| Tài nguyên | admin | cashier | agent | operator | tech | customer |
|---|---|---|---|---|---|---|
| Cấu hình hệ thống / sản phẩm | RW | R | — | — | R thiết bị | — |
| POS bán vé | RW | RW | — | — | — | — |
| Portal đại lý | R | — | RW hạn mức | — | — | — |
| Website đặt vé | — | — | — | — | — | RW |
| Soát vé / mở tay | RW | — | — | RW | mở thử | — |
| CRUD thiết bị | RW | — | — | — | RW | — |
| Báo cáo toàn hệ thống | RW | quầy mình | đại lý mình | cổng | nhật ký TB | vé mình |
| MFA | bắt buộc | tùy site | — | — | bắt buộc | — |

Audit log: mọi mutation ghi `AuditLog` (user, action, entity, id, ip, payload tóm tắt).

## 6. Hiệu năng cổng

- Xác thực local (máy trạm) P95 < 300ms, P99 < 800ms.
- Mở cửa TAK sau Allow P95 < 500ms.
- Không phụ thuộc vòng mạng dài tới cổng thanh toán khi soát vé.

## 7. Tích hợp

| Hệ thống | Hợp đồng |
|---|---|
| Chuyển khoản VietQR | Xem 7.1 |
| SMS / Email | Adapter `Notifier`; mặc định ghi `NotificationLog` (không gửi ngoài nếu thiếu key) |
| MISA meInvoice / AMIS Kế toán | Xem 7.2 |
| FaceBox webhook | `POST /api/face/parking/Snap\|Verify\|card\|WGCard` — map DeviceID → làn → validate ticket hoặc hội viên |
| TAK TCP | Heartbeat cmd 86, OpenDoor 44, CloseDoor 46, card event 83 |
| VHB | TCP text Open/Close |

### 7.0 Tham số hệ thống (`AppSetting`)

- Tham số nghiệp vụ (tài khoản nhận tiền, thời hạn QR, giữ chỗ, webhook SePay/Casso, toàn bộ cấu hình MISA, VAT, tài khoản hạch toán) lưu trong bảng `AppSetting` (`key`, `value`, `updatedBy`, `updatedAt`) và sửa ở trang **Tham số hệ thống** (`/app-settings`, chỉ admin); có hiệu lực sau tối đa 5 giây, không cần khởi động lại.
- Thứ tự ưu tiên: giá trị đã lưu > biến môi trường trùng tên khoá (dự phòng) > mặc định trong code. `.env` chỉ giữ hạ tầng (DB, cổng, token trạm, khoá phiên, `SIMULATE_DEVICES`…).
- Giá trị bí mật (API key, mật khẩu, access code) mã hoá AES-256-GCM bằng khoá dẫn xuất từ `STATION_UI_SECRET`; API/giao diện không bao giờ trả lại giá trị, ô để trống = giữ nguyên. Đổi `STATION_UI_SECRET` thì phải nhập lại bí mật.
- Mọi lần sửa ghi `AuditLog` (`update_settings`, chỉ tên khoá, không ghi giá trị). API: `GET/PUT /api/app-settings`. Danh mục khoá và kiểm tra giá trị nằm ở `src/lib/app-settings-defs.ts`; thêm tham số mới chỉ cần thêm một dòng ở đó.

Các khoá nhắc bên dưới (`PAYMENT_SIMULATE`, `MISA_MODE`, `VAT_RATE`…) là khoá trong `AppSetting`.

### 7.1 Thanh toán chuyển khoản VietQR

1. `POST /api/orders/:id/pay {method:"vietqr"}` tạo Payment `pending` với nội dung CK duy nhất `TAK` + 8 ký tự (bỏ ký tự dễ nhầm), hạn `PAYMENT_QR_TTL_MIN` (mặc định 15 phút), trả mã VietQR chuẩn EMVCo/Napas (có số tiền + nội dung, CRC16-CCITT).
2. Ngân hàng báo tiền vào qua webhook SePay (`Authorization: Apikey …`) hoặc Casso (`Secure-Token`). Không cấu hình khoá → 503; sai khoá → 401.
3. Chống trùng theo (`provider`, `externalId`) — webhook gửi lại không phát hành vé lần hai.
4. Khớp: chuẩn hoá nội dung (bỏ dấu cách/chấm ngân hàng chèn), tìm mã `TAK…`; tài khoản nhận phải khớp `VIETQR_ACCOUNT_NO` khi đã cấu hình.

| Kết quả `BankTransaction` | Điều kiện | Xử lý |
|---|---|---|
| `matched` | Đúng mã, đủ tiền (thừa ghi chú) | Payment `success` → phát hành vé → job MISA |
| `amount_mismatch` | Đúng mã, thiếu tiền | Không phát hành; kế toán xử lý |
| `late` | Phiên hết hạn / đơn đã huỷ / đã trả bằng cách khác | Khớp tay (mở lại đơn) hoặc hoàn tiền |
| `duplicate` | Đơn đã thanh toán trước đó | Hoàn tiền cho khách |
| `unmatched` | Không có mã | Khớp tay theo mã đơn ở trang "Thanh toán & MISA" |
| `ignored` | Sai tài khoản / không phải tiền bán vé | Ghi chú lý do |

5. Worker nền (`INTEGRATION_WORKER_SEC`, mặc định 15s) hết hạn phiên quá giờ; đơn không còn phiên hợp lệ → `cancelled`, nhả tồn.
6. Thu ngân có thể "Xác nhận thủ công" (bắt buộc ghi chú, ghi audit) khi đã kiểm tra sao kê nhưng webhook không về.
7. `PAYMENT_SIMULATE=true` hiện nút "Giả lập tiền về" — chạy đúng luồng webhook; tắt khi vận hành thật.

### 7.2 MISA (meInvoice + AMIS Kế toán)

- `MISA_MODE`: `simulate` (mặc định, chạy trọn luồng, trả mã giả) | `live` | `off`.
- Đơn `issued` → job `meinvoice_publish` (hoá đơn điện tử) + `amis_sale` (chứng từ bán hàng). Hoàn vé / huỷ đơn đã thu → job `amis_refund`, hoá đơn chuyển `needs_adjustment` (lập HĐ điều chỉnh/thay thế trên meInvoice).
- Hàng đợi `IntegrationJob`: khoá chống trùng `dedupeKey`, thử lại sau 1, 5, 15, 60, 180, 360, 720 phút, tối đa 8 lần; job `running` quá 5 phút được trả về hàng đợi; admin "Thử lại" / "Huỷ" trên UI.
- Số liệu: giá vé đã gồm VAT (`VAT_RATE`, mặc định 10%) → tiền trước thuế = round(giá / (1 + VAT)); giảm giá voucher/đại lý phân bổ theo tỷ lệ dòng, dòng cuối nhận phần dư làm tròn; tổng hoá đơn luôn bằng tổng đơn. Số tiền bằng chữ tiếng Việt.
- Hạch toán AMIS: bán hàng Nợ 1111 (tiền mặt) / 1121 (CK, POS) / 131 (công nợ đại lý) — Có 5113, Có 33311; hoàn tiền Nợ 5213 + 33311 — Có TK đã thu. Tài khoản cấu hình qua `MISA_ACC_*`.
- Mọi lời gọi MISA ghi `WebhookCallLog` (outbound) với mật khẩu/khoá được che.
- **Trước khi bật `live`**: đối chiếu URL, tên trường payload và `voucher_type` với tài liệu tích hợp MISA cấp cho doanh nghiệp; chạy thử trên môi trường test.

### 7.3 Đối soát bổ sung

`/api/reports/reconciliation` cảnh báo: giao dịch ngân hàng cần xử lý, Payment VietQR `success` không có giao dịch đối ứng, đơn kẹt `issuing`, job MISA lỗi hết lượt, hoá đơn lỗi / chờ MISA quá 1 giờ / cần điều chỉnh.

## 8. Bảo mật

- Mật khẩu: scrypt + salt.
- MFA TOTP (RFC 6238): admin/tech bắt buộc, thu ngân tự bật được; xem mục 14.
- Khoá ký phiên `SESSION_SECRET` hoặc `STATION_UI_SECRET`: production thiếu khoá
  đủ mạnh (>= 32 ký tự) thì từ chối tạo phiên, không dùng giá trị mặc định.
- Cookie phiên httpOnly.
- API mutation: phiên đăng nhập hoặc `X-Station-Token`.
- FaceBox webhook không yêu cầu token (thiết bị OEM), chỉ nhận từ mạng nội bộ khuyến nghị.
- Rate limit API bán vé / soát vé.
- Không trả password thiết bị trên API công khai.
- `SIMULATE_DEVICES` chỉ bật khi test.

## 9. API chính

| Method | Path | Mô tả |
|---|---|---|
| POST | `/api/auth/login` | Đăng nhập |
| POST | `/api/auth/logout` | Đăng xuất |
| GET | `/api/auth/me` | Phiên hiện tại |
| CRUD | `/api/sites` `/api/users` `/api/products` `/api/vouchers` `/api/customers` `/api/agents` | Danh mục |
| POST | `/api/orders` | Tạo đơn + giữ chỗ |
| POST | `/api/orders/:id/pay` | Thanh toán → phát hành vé; `vietqr` trả `{pending, qr}` |
| POST | `/api/orders/:id/cancel` | Hủy (đơn đã thu → hoàn); `onlyUnpaid` để chỉ huỷ đơn chưa thu |
| GET | `/api/payments/:id` | Trạng thái phiên chuyển khoản + vé đã phát hành |
| POST | `/api/payments/:id/simulate` | Giả lập tiền về (khi `PAYMENT_SIMULATE=true`) |
| POST | `/api/payments/:id/confirm` | Xác nhận thủ công (thu ngân/admin, bắt buộc ghi chú) |
| POST | `/api/payments/webhook/sepay` · `/casso` | Webhook ngân hàng (công khai, xác thực bằng khoá) |
| GET | `/api/integrations` | Cấu hình, giao dịch ngân hàng, job MISA |
| POST | `/api/integrations/bank-transactions/:id` | `match {orderCode}` / `ignore {note}` |
| POST | `/api/integrations/jobs/:id` · `/jobs/run` | Thử lại / huỷ job; chạy hàng đợi ngay |
| POST | `/api/tickets/:code/refund` | Hoàn |
| POST | `/api/tickets/:code/exchange` | Đổi |
| POST | `/api/gate/validate` | Soát vé (server quyết định) |
| POST | `/api/lane/barrier` | Mở/đóng tay |
| GET/POST | `/api/crud/gates\|lanes\|controllers\|faceboxes` | P11 |
| POST | `/api/face/parking/*` | Webhook FaceBox |
| GET | `/api/reports/summary` | Đối soát nhanh |
| GET | `/api/reports/reconciliation` | Order–Payment–Ticket–Usage |
| POST | `/api/offline/sync` | Đồng bộ hàng đợi offline |
| POST | `/api/notify/test` | Thử SMS/Email adapter |

## 10. Offline cổng

1. Máy trạm định kỳ kéo danh sách vé `issued/partial` còn hạn (không kèm PII thừa).
2. Khi mất mạng: validate trên cache; ghi `OfflineQueue`.
3. Khi có mạng: đẩy hàng đợi; xung đột (vé đã used trên trung tâm) → giữ Deny tại trung tâm, ghi `conflict`.
4. Không Allow offline với vé `single` nếu cache đánh dấu đã used local.

## 11. Tiêu chí nghiệm thu tổng

Xem từng nhóm trong [processes.md](./processes.md) mục Acceptance.

## 12. Quyết định phạm vi GĐ0 (chốt 24/12/2026)

- **Mobile:** làm PWA (không làm app native trong đợt này).
- **Combo:** có bán thật — cần logic sinh vé thành phần ở giai đoạn sau (hiện `kind = combo` mới là nhãn).
- **SMS/Email:** tạm thời dùng Email; SMS xử lý tiếp khi có nhà cung cấp.
- **Chính sách hoàn vé:** có chính sách hoàn vé; chi tiết mức hoàn/điều kiện/thời hạn **chờ Đoàn chốt**, chưa ghi số vào tài liệu này.
- **Hoàn/đổi:** duyệt 2 bước (người tạo yêu cầu khác người duyệt) ở giai đoạn sau.
- **P11 cổng/làn/thiết bị:** để lại, tích hợp sau khi có thiết bị — không nghiệm thu trong đợt P01–P10.

## 13. Nguyên tử đồng thời (GĐ1)

Bốn điểm tranh chấp dùng câu lệnh SQL một-phát có điều kiện trên SQLite (khóa ghi
của SQLite giữ suốt câu lệnh, đúng cả khi nhiều tiến trình cùng ghi một file DB;
không dựa vào khóa trong bộ nhớ tiến trình):

- **Giữ tồn (P03-07):** `reserveCapacity` là một `INSERT ... SELECT ... WHERE used + qty <= capacity`,
  trong đó `used` = vé của đơn đã chốt + hold còn hạn của đơn chưa chốt (cùng cách tính `soldAndHeld`).
- **Hạn mức đại lý (P04-10):** trừ `creditUsed` bằng `UPDATE ... WHERE creditUsed + total <= creditLimit`,
  nằm cùng transaction với giành quyền thanh toán đơn và ghi `Payment success`; thất bại rollback toàn bộ.
- **Voucher (P02-05):** giành lượt ngay khi tạo đơn bằng `UPDATE ... WHERE usedCount < maxUses`
  (kèm active/thời hạn); đơn thua bị từ chối "Voucher đã hết lượt sử dụng", không giảm giá hai lần.
  Đơn huỷ/hết hạn chờ thanh toán trước khi phát hành thì nhả lượt; vé đã phát hành rồi hoàn không nhả.
  Cờ `Order.voucherClaimed` đánh dấu đơn đã giành lượt (đơn cũ chưa có cờ được giành tại `finalizePaidOrder`).
- **Soát vé (P06-03):** trừ lượt bằng `updateMany` có điều kiện `usedCount < maxUses` trong transaction như trước.

Cả bốn ca có test đồng thời tự động trên DB SQLite tạm: `src/domain/concurrency.test.ts` (chạy trong `npm test`).

## 14. Bảo mật GĐ2 — MFA, secret phiên, ma trận quyền

- **MFA TOTP** (`src/lib/totp.ts`, RFC 6238, SHA1/6 số/30 giây, lệch ±1 chu kỳ):
  admin/tech bắt buộc; thu ngân tự bật được; vai trò khác không dùng.
  Lần đầu đăng nhập bằng mật khẩu, admin/tech chưa enroll nhận **phiên hạn chế**
  chỉ vào được màn `/mfa` (quét QR bằng ứng dụng xác thực, nhập mã xác nhận đúng
  mới bật) — không khóa chết tài khoản, nhưng không dùng được chức năng khác.
  Đã enroll thì đăng nhập phải nhập mã TOTP sau mật khẩu; sai mã bị từ chối,
  giới hạn tần suất riêng cho mã xác thực.
- **Secret MFA** lưu mã hoá AES-256-GCM (`User.mfaSecretEnc`, cùng cơ chế
  AppSetting), chỉ hiện đúng một lần lúc enroll, API không bao giờ trả lại.
  Tự tắt phải nhập mã hiện tại (vai trò bắt buộc không tự tắt); quản trị đặt lại
  MFA cho người mất điện thoại qua `POST /api/auth/mfa {action:"admin-reset"}`,
  mọi thao tác MFA ghi audit.
- **Secret phiên production:** `SESSION_SECRET` hoặc `STATION_UI_SECRET` >= 32 ký tự;
  thiếu/yếu ở production thì đăng nhập trả 503 rõ ràng. Bí mật AppSetting/MFA ở
  production cũng không mã hoá bằng khoá mặc định khi thiếu `STATION_UI_SECRET`.
- **Ma trận quyền vá lệch mục 5:** soát vé bỏ vai trò thu ngân (403 đúng mã);
  báo cáo tổng hợp toàn hệ thống chỉ admin; khách/đại lý chỉ thấy vé và QR vé
  của mình kể cả khi tìm theo mã vé; phiên hạn chế enroll bị 403 ở mọi API
  nghiệp vụ. Đọc danh mục sản phẩm/địa điểm vẫn mở cho các kênh bán (cần để bán vé),
  ghi vẫn chỉ admin.
- Test tự động: `src/lib/security.test.ts` trong `npm test` (TOTP chuẩn RFC,
  enroll sai/đúng mã, phiên hạn chế, secret production, ma trận quyền ca chính).
- Deploy: chạy `prisma db push` thêm cột `User.mfaSecretEnc/mfaPendingSecretEnc`;
  tài khoản admin/tech hiện có sẽ bị buộc enroll ở lần đăng nhập kế tiếp.

## 15. Giao diện mẫu B Emerald + SEO (chốt 24/12/2026)

Đoàn chốt **mẫu B Emerald Venue** (xanh ngọc `#0E7C5B`, vàng `#F2C14E`, nền
`#EFF6F0`) cho 4 bề mặt bán vé, theo mockup bản giàu nội dung đã duyệt:

- **Website `/shop`:** topbar, hero + cảnh minh họa SVG, marquee, chọn vé/combo
  theo sản phẩm thật + tóm tắt đơn, trải nghiệm, quy trình, hỏi đáp, thanh mua
  dính đáy, footer; luồng chọn vé → VietQR → vé điện tử dùng API thật.
  Nội dung marketing là chữ chung, không bịa đánh giá/giá/giờ mở cửa; số liệu
  hero lấy từ danh mục vé thật. Cảnh SVG thay bằng ảnh thật của điểm đến khi có.
- **Mobile PWA:** manifest + icon + service worker, màn `/my-tickets` (Vé của
  tôi) dùng API vé thật, lối tắt nhanh, banner combo chỉ hiện khi có sản phẩm
  combo thật. Service worker/cài đặt đầy đủ cần **HTTPS hoặc localhost**;
  HTTP qua IP LAN không phải secure context nên chỉ chạy web thường, không vỡ.
  API không bao giờ bị cache để trạng thái vé/thanh toán luôn tươi.
- **POS `/pos`:** nút loại vé lớn theo tên nghiệp vụ (không phơi mã kỹ thuật),
  giỏ, tổng thu, tiền khách đưa/tiền thừa, tiền mặt/QR, in vé + bill, đơn gần
  đây từ API thật. Hoàn vé vẫn ở Đơn hàng; duyệt hoàn 2 bước là giai đoạn sau,
  màn POS ghi rõ chưa áp dụng.
- **Kiosk `/kiosk`:** màn chờ thu hút (cảnh + marquee + giá combo thật), luồng
  chạm mua → chọn vé → QR → nhận vé, tự về màn chờ sau khi xong/không thao tác
  để không lộ mã vé khách trước.
- **SEO:** metadata title/description/OpenGraph/Twitter + canonical cho `/shop`,
  JSON-LD Event/Offer/FAQ chỉ từ sản phẩm/giá/địa điểm thật trong DB (DB lỗi
  thì bỏ qua), `sitemap.xml` + `robots.txt` (chỉ mở `/shop` cho máy tìm kiếm),
  heading semantic, alt cho mã QR. Đặt `NEXT_PUBLIC_SITE_URL` khi deploy để
  canonical/sitemap dùng đúng tên miền công khai.
- Không đụng P11/thiết bị; combo hiển thị theo sản phẩm thật, logic sinh vé
  thành phần và duyệt hoàn/đổi 2 bước vẫn là giai đoạn sau.

## 16. Xây lại phân quyền RBAC (Đoàn duyệt plan 24/12/2026)

Rà soát 24/12 kết luận phân quyền cũ (6 role cố định viết tay từng route) sơ sài
ở trọng tâm thương mại: không permission chi tiết/role tùy biến, không scope
địa điểm/quầy/ca, thu ngân tự duyệt tiền, phiên không thu hồi, token trạm dùng
chung. Plan xây lại chia RBAC-0..7, mỗi giai đoạn PR riêng + test hai chiều.

**RBAC-1 Nền tảng (giai đoạn này):**

- Permission catalog `module.action` trong `src/lib/rbac/catalog.ts` (nguồn sự
  thật), role hệ thống: Quản trị, Quản lý điểm, Thu ngân, Soát cổng,
  Kế toán/Đối soát, Kỹ thuật, Đại lý, Khách; seed đồng bộ vào DB, role tùy
  biến tạo ở RBAC-6 không bị seed xóa.
- Schema: `Permission`, `Role`, `RolePermission`, `UserRole` (scope
  site/quầy/làn, site null = toàn hệ thống); `User.tokenVersion` +
  `mustChangePassword` (enforce ở RBAC-5); giữ cột `User.role` cũ làm fallback.
- Backfill: `npm run db:seed` hoặc `npm run db:rbac` gán UserRole từ role cũ +
  site hiện có, idempotent; user có role cũ không hợp lệ được liệt kê để admin
  xử lý tay, không tự gán quyền.
- Enforce tập trung `src/lib/rbac/policy.ts`: `requirePermission` + `scopeWhere`,
  cờ `RBAC_MODE=legacy|shadow|enforce` (mặc định legacy; shadow ghi audit
  `rbac_shadow_deny` không chặn; rollback bằng đổi cờ). Đã gắn shadow vào xác
  nhận thanh toán thủ công, hoàn vé, hủy đơn. `/api/auth/me` trả permissions.
- Chưa làm: enforce API tiền bạc/cấu hình (RBAC-2), scope site/quầy/ca
  (RBAC-3), maker-checker (RBAC-4), thu hồi phiên/station credential (RBAC-5),
  UI quản trị role (RBAC-6), audit chuẩn (RBAC-7).

**RBAC-2 Enforce API tiền bạc/cấu hình:**

- Cổng `requireAccess(req, legacyRoles, permission)` trong
  `src/lib/rbac/policy.ts`: `legacy` chỉ role cũ (rollback), `shadow` role cũ
  quyết định + ghi audit `rbac_shadow_deny` khi quyền mới lệch hai chiều,
  `enforce` permission mới quyết định (role cũ chỉ là fallback suy quyền khi
  chưa backfill). Mặc định vẫn legacy; bật enforce sau khi chạy migration +
  `npm run db:rbac` + theo dõi shadow.
- Đã áp cho: xác nhận thanh toán thủ công, khớp tay/xem giao dịch ngân hàng,
  job tích hợp, hoàn/đổi vé, hủy đơn, tạo/xem đơn, thu tiền mặt/POS
  (`payment.collect`), voucher, sản phẩm/giá, địa điểm, đại lý/hạn mức, cấu
  hình tích hợp/secret (`integration.manage`, chỉ admin), cấu hình trạm, quản
  lý user, báo cáo, khách hàng, audit. Role mới Quản lý điểm/Kế toán dùng được
  ở enforce qua UserRole. Thu hẹp chủ đích: Soát cổng không còn xem danh sách
  khách hàng (PII) ở enforce. Thu ngân giữ quyền tiền bạc tương đương hiện tại
  tới khi tách maker-checker ở RBAC-4.
- Catalog bổ sung `order.create`, `site.manage`, `customer.delete`.
- Vá IDOR: đại lý/khách thiếu liên kết thấy phạm vi rỗng ở đơn/đại lý; tạo đơn
  suy kênh + chủ đơn từ actor (khách chỉ web cho mình, đại lý chỉ kênh agent
  của mình, thu ngân POS/kiosk không gắn agentId lấy chiết khấu), site/customer
  gửi lên phải tồn tại.
- Chưa làm: scope site/quầy/ca (RBAC-3), maker-checker (RBAC-4), thu hồi
  phiên/station credential (RBAC-5), UI quản trị role (RBAC-6), audit chuẩn
  (RBAC-7).

**RBAC-3 Phạm vi site/quầy/ca:**
- Schema `Counter` (quầy theo địa điểm) + `Shift` (ca thu ngân mở/đóng, tiền
  đầu ca, dự kiến/đếm được/chênh lệch, tổng QR); đơn gắn `counterId/shiftId`
  nullable, đơn cũ không ca vẫn đọc được. Migration
  `20261224090000_rbac3_counter_shift`. `npm run db:rbac` tạo sẵn Quầy 1 mỗi
  địa điểm.
- Scope site theo RBAC_MODE: legacy không lọc, shadow ghi audit
  `rbac_shadow_deny` không chặn, enforce nhân viên gắn site chỉ xem/thao tác
  đơn, vé, báo cáo, làn soát vé thuộc site mình; admin/kế toán tổng toàn hệ;
  khách/đại lý giữ phạm vi đơn/vé của mình.
- Thu ngân bán POS/kiosk ở enforce phải có ca mở, đơn tự gắn ca/quầy; đóng ca
  chốt tiền mặt dự kiến = đầu ca + tiền mặt thu − hoàn đã duyệt, ghi chênh
  lệch so với tiền đếm. Màn POS có mở ca/chọn quầy/đóng ca theo tên nghiệp vụ.
- Báo cáo tổng hợp lọc theo site (`report.view_site`): quản lý điểm/kế toán/
  thu ngân xem phạm vi điểm mình ở enforce.
- Chưa làm: maker-checker (RBAC-4), thu hồi phiên/station credential
  (RBAC-5), UI quản trị role (RBAC-6), audit chuẩn (RBAC-7).

**RBAC-4 Duyệt 2 bước (maker-checker):**
- Schema `ApprovalRequest` (migration `20261224100000_rbac4_approval`):
  đề xuất → duyệt/từ chối/hết hạn, người đề xuất không tự duyệt, lý do đề
  xuất và lý do duyệt/từ chối bắt buộc ở enforce, audit đầy đủ, đề xuất
  trùng đối tượng đang chờ không nhân đôi, duyệt thực thi đúng một lần
  (giành quyền nguyên tử pending → processing).
- Áp cho hoàn vé, đổi vé, xác nhận thanh toán thủ công, khớp tay ngân hàng,
  tạo/sửa hạn mức đại lý. Số tiền trên ngưỡng `APPROVAL_THRESHOLD_VND`
  (mặc định đề xuất 500.000đ, sửa ở Tham số hệ thống hoặc .env — Đoàn chỉnh
  theo vận hành, chưa phải chốt cuối) phải chờ người khác duyệt; dưới ngưỡng
  xử lý trực tiếp. Hạn duyệt `APPROVAL_EXPIRY_HOURS` mặc định 72 giờ.
- Thu ngân ở enforce chỉ còn `approval.request` (bỏ `ticket.refund.approve`,
  `payment.confirm_manual`, `bank.match`); quản lý điểm/admin có
  `approval.approve` trong phạm vi site. Legacy/shadow giữ hành vi cũ,
  shadow ghi audit `rbac_shadow_deny` khi việc trên ngưỡng thực thi ngay.
- Đề xuất chưa duyệt không đổi trạng thái vé/tiền nên không trừ tiền ca
  RBAC-3; hoàn đã duyệt mới ghi RefundRequest và vào chốt ca. Màn
  `/approvals` (Chờ duyệt) theo tên nghiệp vụ: hàng đợi duyệt + đề xuất của tôi.
- Chưa làm: thu hồi phiên/station credential (RBAC-5), UI quản trị role
  (RBAC-6), audit chuẩn toàn route (RBAC-7).

**RBAC-5 Tài khoản/session/station:**
- Thu hồi phiên ngay: cookie mang `tokenVersion`, server đọc trạng thái user
  hiện tại mỗi request (không tin role đóng băng 12h). Khóa tài khoản, hạ/đổi
  vai trò, reset mật khẩu, reset/tắt MFA đều tăng `tokenVersion` — phiên cũ
  trả 401 ngay. Đổi mật khẩu tự phục vụ thu hồi mọi phiên khác.
- Vòng đời tài khoản: bỏ mật khẩu mặc định `123456`; tạo mới cấp mật khẩu tạm
  ngẫu nhiên hiện một lần + `mustChangePassword` (phiên hạn chế, phải đổi trước
  khi dùng hệ thống). Chính sách mật khẩu tối thiểu 8 ký tự có chữ+số, chặn
  mật khẩu yếu/dễ đoán/trùng username. Validate role; chặn admin tự khóa/đổi
  vai trò chính mình và khóa/hạ quyền admin cuối cùng. Seed không còn mật khẩu
  đoán được: env `SEED_<USERNAME>_PASSWORD` hoặc tạm ngẫu nhiên in một lần,
  production chỉ tạo admin trừ khi `SEED_DEMO_USERS=1`, user đã có không reset.
- Station credential riêng từng trạm/làn (`StationCredential`, migration
  `20261224110000_rbac5_station_credential`): DB chỉ lưu hash token, token rõ
  hiện một lần khi cấp/đổi qua `/api/stations` (quyền `station.manage`).
  Trạm chỉ quyền tối thiểu soát vé/mở barrier/snapshot-sync trong site/làn của
  credential, audit truy được trạm. Token dùng chung cũ còn chấp nhận giai
  đoạn chuyển đổi kèm audit cảnh báo `station_legacy_token_used`; tắt bằng
  `STATION_LEGACY_TOKEN=off` khi mọi trạm đã có credential riêng (Đoàn chốt
  ngày tắt). FaceBox webhook xác thực nguồn thuộc P11 thiết bị, chưa làm đợt này.
- Chưa làm: UI quản trị role (RBAC-6), audit chuẩn toàn route (RBAC-7).

**RBAC-6 UI quản trị role:**
- API `/api/roles` (quyền `role.manage`, legacy chỉ admin): danh sách role hệ
  thống + tùy biến, tạo/sửa/xóa role tùy biến (role hệ thống không xóa; sửa
  quyền role hệ thống phải xác nhận cảnh báo vì `db:rbac` đồng bộ lại catalog),
  gán/thu hồi role kèm scope site/quầy/làn (`/api/roles/assign`), xem
  permission hiệu lực của user (`/api/roles/users/[id]`).
- Chống tự khóa quyền: không bỏ `role.manage` khỏi người giữ cuối cùng qua
  sửa role hay thu hồi gán; không thu hồi role cuối cùng của tài khoản (tránh
  fallback role cũ hồi quyền); gán role cho user chưa backfill vật chất hóa
  role cũ trước để không mất quyền. Mọi thay đổi role/gán quyền ghi audit
  before/after và tăng `tokenVersion` thu hồi phiên tài khoản liên quan.
- UI `/roles` Phân quyền theo tên nghiệp vụ: ma trận permission nhóm theo
  module, chọn scope, tài khoản theo role, quyền hiệu lực. Menu toàn app đọc
  permission từ `/api/auth/me` (enforce ẩn theo permission; legacy/shadow giữ
  fallback role cũ), server vẫn là chốt cuối.
- Chưa làm: audit chuẩn toàn route + ma trận test toàn hệ (RBAC-7).

**RBAC-7 Audit chuẩn + ma trận test toàn route (khép plan RBAC):**
- Audit mọi mutation: bổ sung thiết bị/cổng/làn/controller/FaceBox CRUD, cấu
  hình trạm, voucher, khách hàng, job tích hợp chạy tay, gửi thử thông báo,
  offline enqueue/sync, đăng ký khách, đăng xuất, soát vé tại cổng (actor +
  kết quả). Thay đổi nhạy cảm ghi before/after (thiết bị, cấu hình trạm,
  voucher, khách hàng, role/gán quyền từ RBAC-6).
- Bị từ chối quyền (403) ghi audit `access_denied` kèm permission/đường dẫn/
  vai trò; đăng nhập sai (sai mật khẩu, tài khoản khóa, sai mã MFA) ghi
  `login_failed` kèm lý do. Audit tự che secret/token/mật khẩu/API key trong
  detail (đệ quy) và cắt detail quá dài — không bao giờ lưu giá trị bí mật.
- Route còn dùng danh sách role viết tay (thiết bị, sự kiện, barrier, offline,
  trạng thái TAK, QR vé, chi tiết/simulate thanh toán, danh mục sản phẩm/địa
  điểm, soát vé) chuyển sang cổng permission tập trung; catalog thêm
  `device.view` (soát cổng/thu ngân/quản lý điểm/kỹ thuật xem thiết bị).
- Test ma trận tự động (`src/lib/rbac/rbac7.test.ts`, chạy trong `npm test`):
  manifest khai báo đủ 57 route (48 protected + 9 công khai chủ đích kèm lý
  do: đăng nhập/đăng xuất, danh mục shop, đăng ký khách, 2 webhook ngân hàng,
  3 route FaceBox P11 chờ thiết bị); thêm route mới quên khai báo là test đỏ.
  Mọi route protected gọi không đăng nhập phải 401; khách gọi API quản
  trị/tiền bạc ở enforce phải 403 + audit `access_denied` + DB không đổi;
  mutation route nào cũng phải ghi audit hoặc nằm trong ngoại lệ ghi rõ
  (webhook có WebhookCallLog, approvals audit ở domain, FaceBox P11).
- **Checklist bật enforce an toàn:** (1) chạy migration + `npm run db:rbac`;
  (2) đặt `RBAC_MODE=shadow`, vận hành thử và rà audit `rbac_shadow_deny`
  đến khi hết lệch ngoài dự kiến; (3) hướng dẫn quầy mở ca, cấp credential
  riêng từng trạm, tạo tài khoản duyệt thứ hai cho việc trên ngưỡng;
  (4) chuyển `RBAC_MODE=enforce`, theo dõi audit `access_denied` những ngày
  đầu; (5) rollback chỉ đổi cờ về `legacy` (thu hồi phiên vẫn luôn bật).
- Ngoài RBAC còn lại: GĐ3 email thật/combo sinh vé thành phần, GĐ4 xuất
  Excel/sao lưu/giám sát, P11 thiết bị thật (gồm xác thực nguồn FaceBox
  webhook và tắt token trạm dùng chung cũ theo ngày Đoàn chốt).

**Màn hình Quản lý người dùng + Hồ sơ (24/12/2026, Đoàn phát hiện thiếu UI):**

- `/users` (quyền `user.manage`): danh sách tài khoản kèm vai trò/phạm vi
  site/quầy/làn, tìm kiếm/lọc vai trò/trạng thái/địa điểm; tạo nhân viên
  chọn vai trò RBAC + phạm vi, mật khẩu tạm hiện một lần + sao chép, bắt
  đổi lần đầu; khóa/mở khóa, đặt lại mật khẩu (một lần), đặt lại MFA, đổi
  vai trò/phạm vi chính; xác nhận trước thao tác nhạy cảm, chặn tự
  khóa/đổi vai trò mình và khóa quản trị cuối.
- `/profile` Hồ sơ của tôi (bấm tên ở góc tài khoản hoặc menu): họ tên,
  tên đăng nhập, vai trò/phạm vi, trạng thái MFA; sửa họ tên (schema User
  chưa có email/số điện thoại), đổi mật khẩu, tự bật/tắt MFA (vai trò bắt
  buộc admin/tech không tự tắt), đăng xuất; không tự nâng quyền.
- API bổ sung: `GET /api/users` kèm assignments/roles/sites/counters/lanes,
  `POST /api/users` action `reset_password`/`reset_mfa` + tạo/đổi bằng
  `roleId` kèm scope; `GET/PATCH/POST /api/auth/profile`. Audit mọi thay đổi,
  không trả hash/mật khẩu.
