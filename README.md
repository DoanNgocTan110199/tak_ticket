# TAK Ticket

Phần mềm quản lý vòng đời vé: cấu hình sản phẩm, bán đa kênh, thanh toán, phát hành QR, soát vé tại cổng (server quyết định rồi mới mở TAK/VHB), đại lý, hoàn/đổi, đối soát.

Đặc tả: [docs/BRD.md](docs/BRD.md), [docs/SRS.md](docs/SRS.md), [docs/processes.md](docs/processes.md).

## Chạy

```bash
cd tak_ticket
npm install
npx prisma db push
npm run db:seed
npm run dev
```

Mở http://localhost:3040

| User | Mật khẩu | Vai trò |
|---|---|---|
| admin | admin123 | Quản trị |
| cashier | cashier123 | POS |
| operator | operator123 | Soát vé |
| tech | tech123 | Thiết bị |
| agent | agent123 | Đại lý |
| customer | customer123 | Website |

`SIMULATE_DEVICES=true` (mặc định seed): opener TAK luôn OK, không mở TCP.

Website khách: `/shop`  
Kiosk: `/kiosk`  
Soát vé: `/gate` — dán mã `TKxxxxx` sau khi bán POS.

## Phần cứng

Catalog Gate → Lane → FaceBox / Controller (TAK.01 / VHB.01) tái sử dụng mô hình `x-parking-special`.

FaceBox webhook: `POST /api/face/parking/Snap|Verify|card` — map DeviceID → làn → xác thực vé → **mới** mở barrier. Không enroll vé một lần xuống whitelist.
