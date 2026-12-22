# 03 · Kế hoạch xây dựng — HOLO Workshop

Nguyên tắc:
- **Dựng từ khuôn HOLO** (bỏ phần bán tại quầy): đăng nhập, phân quyền, i18n, sáng / tối &
  màu, tour hướng dẫn, kiểm tra bản mới, sao lưu, launcher Windows, bộ cài, Docker, CI, ca thu tiền, nhật ký; thêm
  phần riêng của xưởng: mặt hàng & kho theo lô, định mức BOM có phiên bản, công đoạn & máy, kế hoạch, lệnh sản
  xuất, giá thành, truy xuất lô, đơn hàng.
- **Lệnh sản xuất, BOM, giá thành viết gọn để dùng lại** cho HOLO Construction, HOLO Farm (xem `CLAUDE.md`).
- **Mỗi giai đoạn kết thúc bằng một bản dùng được.** Quy tắc nghiệp vụ theo mã trong `02-dac-ta.md`; test đặt tên
  theo mã (ví dụ `BR-W10 phát lệnh kiểm vật tư…`).
- Giấy phép & miễn trừ bắt buộc theo khuôn: `MIEN-TRU-TRACH-NHIEM.md`, `DIEU-KHOAN-BO-SUNG.md`, `SECURITY.md`,
  ô đồng ý ở màn Thiết lập lần đầu.

## Tên

| | Giá trị |
|---|---|
| Tên hiển thị | HOLO Workshop |
| Tên kỹ thuật (exe, thư mục dữ liệu, registry, mutex) | `WorkshopHoloAI` |
| Repo | GitHub `sondv18/holo_workshop` (thư mục máy `D:/ai_code/holo_workshop`) |
| Thư mục dữ liệu Windows | `%LOCALAPPDATA%\WorkshopHoloAI\data` (CSDL `ws.db`, sao lưu `ws-*.db`) |
| Tiền tố biến môi trường | `WS_` (`WS_DATA_DIR`, `WS_WEB_DIR`, `WS_PORT`, `WS_MODE`, `WS_ALLOW_LAN`, `WS_PUBLIC_HOSTS`, `WS_SECRET`, `WS_SETUP_TOKEN`) |
| Cookie phiên | `wssid` |
| Khóa localStorage | `ws.` (`ws.lang`, `ws.mode`, `ws.accent`, `ws.menu`, `ws.nav`); tour `holo.onb.v1:workshop:…` |
| Gói | `@workshop/shared`, `@workshop/web`, `@workshop/server` |
| Cổng mặc định | 48390 |
| Ảnh Docker | `ghcr.io/sondv18/holo_workshop` |

> Đã phát hành thì **không đổi tên kỹ thuật** (thư mục dữ liệu, exe, registry) — máy đã cài sẽ mất dữ liệu.

## Giai đoạn 0 — Dựng khung ✅
- Sao chép khuôn → đổi tên theo bảng trên; bỏ bán tại quầy và phần riêng của khuôn; đổi chữ ngành sang xưởng; favicon,
  icon đăng nhập, `launcher/assets/app.ico` hình nhà xưởng.
- Vai trò: Chủ xưởng, Quản lý, Kế hoạch sản xuất, Thủ kho, Tổ trưởng / công nhân, Kiểm tra chất lượng, Kinh
  doanh / thu ngân.

## Giai đoạn 1 — MVP xưởng → bản 0.1 ✅

| STT | Màn hình | Ghi chú |
|---|---|---|
| 1 | Tổng quan | lệnh đang mở / trễ, dở dang, tỷ lệ lỗi 7 ngày, công đoạn đang có hàng chờ, đơn sắp tới hạn, vật tư dưới mức tối thiểu |
| 2 | Đơn hàng | danh sách lọc trạng thái / trễ / còn nợ, tìm mã / tên / điện thoại; tạo / sửa (lý do), xác nhận, lập lệnh cho phần thiếu, giao + in phiếu, thu / hoàn, hủy, lịch sử |
| 3 | Lệnh sản xuất | danh sách, lập lệnh; chi tiết: phát lệnh (thiếu vật tư), cấp / trả vật tư theo lô, ghi sản lượng từng công đoạn, nhập kho, quyết toán, hủy, in lệnh, giá thành |
| 4 | Kế hoạch & năng lực | vật tư còn cần so với tồn; tải công đoạn so với năng lực |
| 5 | Mặt hàng & kho | mặt hàng, lô (nhập, hủy, kiểm kê), sổ kho |
| 6 | Định mức (BOM) | phiên bản, bản nháp, áp dụng, giá thành định mức |
| 7 | Công đoạn & máy | năng lực, chi phí giờ máy / giờ công, công đoạn kiểm tra chất lượng |
| 8 | Truy xuất lô | cây ngược / xuôi từ mã lô, mã lệnh, mã phiếu giao |
| 9 | Ca thu tiền | mở / đóng ca, đếm tiền, chênh lệch |
| 10 | Báo cáo | sản lượng, năng suất & lỗi theo công đoạn, công suất máy, giá thành thực tế so định mức, dở dang, giá vốn hàng giao, lãi gộp, công nợ; xuất Excel |
| 11 | Nhật ký, Nhân viên, Cài đặt, Hướng dẫn | theo khuôn; nạp dữ liệu mẫu xưởng mộc |

**Xong khi:** một vòng của xưởng chạy trọn: nhận đơn → xác nhận → lập lệnh cho phần thiếu → phát lệnh → cấp vật
tư theo lô → ghi sản lượng qua các công đoạn, kiểm tra chất lượng → nhập kho → quyết toán giá thành → giao hàng →
thu tiền → truy xuất lô → đóng ca khớp tiền. Test đặt tên theo mã BR‑W01..BR‑W30.

## Giai đoạn 2 → bản 0.2
1. Nhà cung cấp, phiếu mua hàng, công nợ nhà cung cấp; quy đổi đơn vị mua / dùng.
2. Lệnh con tự sinh cho bán thành phẩm (BOM nhiều tầng), MRP đơn giản theo hẹn giao.
3. Lịch máy, bảo trì định kỳ, dừng máy có lý do; OEE.
4. Màn ghi sản lượng gọn cho máy tính bảng tại công đoạn; quét mã lô / mã lệnh.
5. Tem lô, mã QR lô; in phiếu cấp vật tư.

## Giai đoạn 3 → bản 1.0
- Nhiều xưởng / kho; chuyển kho.
- Tính lương khoán theo sản lượng công đoạn.
- Kiểm thử tại xưởng thật ít nhất một tuần; phát hành `v1.0.0`: Setup.exe, portable.zip, Docker, `install.sh`.
