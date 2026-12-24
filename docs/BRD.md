# BRD — Phần mềm quản lý vé TAK Ticket

Tài liệu yêu cầu nghiệp vụ. Nguồn: `Motacautrucquytrinhquanlyve.pdf`. Bổ sung P11 từ mô hình cổng/làn/FaceBox/TAK của `x-parking-special`.

## 1. Mục tiêu

Hệ thống quản trị vòng đời vé tại điểm đến: cấu hình sản phẩm, bán đa kênh, thanh toán, phát hành vé điện tử, soát vé tại cổng, hoàn/hủy/đổi, đại lý, đối soát và báo cáo.

Hai lớp triển khai:

- **Trung tâm**: sản phẩm, đơn hàng, thanh toán, phát hành, đại lý, báo cáo, quản trị.
- **Máy trạm cổng**: catalog thiết bị local, nhận đầu đọc/FaceBox, xác thực vé, mở/đóng TAK/VHB, ghi nhật ký, chạy được khi mạng trung tâm chậm.

## 2. Phạm vi

| Trong phạm vi | Ngoài phạm vi lần này |
|---|---|
| P01–P10 theo tài liệu quy trình | Sửa source `x-parking-special` |
| P11 cổng / làn / FaceBox / TAK / VHB | Gộp phần mềm vé vào máy trạm parking |
| POS, website, kiosk, portal đại lý | FaceBox tự mở cửa theo whitelist |
| Thanh toán tiền mặt, POS, QR giả lập, công nợ đại lý | OTA / đại lý đa cấp sâu |
| Hóa đơn, SMS/Email (adapter, có thể giả lập) | |

## 3. Nguyên tắc nghiệp vụ

1. Tách **Order / Payment / Ticket**. Chỉ phát hành vé khi thanh toán thành công hoặc công nợ đại lý đã duyệt.
2. Mọi kênh bán dùng chung một kho vé, một bảng giá, một chính sách.
3. Soát vé do **server quyết định** Allow/Deny rồi mới mở cổng.
4. Xác thực vé nguyên tử: một vé không được chấp nhận đồng thời tại nhiều cổng.
5. Catalog hiện trường: Địa điểm → Cổng → Làn → FaceBox / Controller.

## 4. Người dùng và vai trò

| Vai trò | Mô tả |
|---|---|
| `admin` | Toàn quyền, cấu hình hệ thống, đối soát |
| `cashier` | Bán vé POS, thu tiền, in vé, hoàn/đổi theo chính sách |
| `agent` | Bán theo hạn mức công nợ, xem công nợ của mình |
| `operator` | Soát vé, giám sát cổng, mở tay khi được cấp |
| `tech` | Cấu hình thiết bị, simulate, nhật ký phần cứng |
| `customer` | Đặt vé website, xem vé đã mua |

## 5. Luồng chính (cấp 1)

1. Quản trị hệ thống
2. Cấu hình sản phẩm vé
3. Tiếp nhận đặt vé
4. Xử lý thanh toán
5. Phát hành ticket
6. Kiểm soát vé tại cổng
7. Vận hành và đối soát

## 6. Nhóm quy trình cấp 2

P01 Quản trị hệ thống · P02 Sản phẩm vé · P03 Đặt vé · P04 Thanh toán · P05 Phát hành ticket · P06 Soát vé · P07 Khách hàng/hội viên · P08 Đại lý · P09 Hoàn/hủy/đổi · P10 Báo cáo · **P11 Cổng, làn và thiết bị**

Chi tiết cấp 3: [processes.md](./processes.md). Yêu cầu phần mềm: [SRS.md](./SRS.md).

## 7. Chỉ số thành công

- Bán vé tại quầy: thanh toán xong mới có QR; thanh toán lỗi không có vé.
- Soát vé: vé hợp lệ mở cổng; quét lần hai bị từ chối; hai cổng đồng thời chỉ một Allow.
- Hoàn vé xong cổng từ chối ngay.
- Đại lý vượt hạn mức không tạo đơn mới.
- Cuối ngày khớp Order – Payment – Ticket – lượt vào – doanh thu.
