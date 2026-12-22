# HOLO Workshop

Phần mềm quản lý **xưởng sản xuất nhỏ** (xưởng mộc, may, cơ khí, bao bì, đồ gia dụng…), thuộc bộ HOLO (cùng
khuôn HOLO POS, HOLO Salon, HOLO Eat, HOLO Content). Chạy offline trên một máy Windows hoặc trên VPS; giao diện
Việt / Anh, sáng / tối; mã nguồn mở GPL-3.0-or-later.

> **Trạng thái: bản 0.1 (MVP Giai đoạn 1)**, xem [`docs/release-notes/v0.1.0.md`](docs/release-notes/v0.1.0.md). Đặc tả ở thư mục [`docs/`](docs/).

- [docs/01 · Mô tả sản phẩm](docs/01-mo-ta-san-pham.md)
- [docs/02 · Đặc tả nghiệp vụ & kỹ thuật](docs/02-dac-ta.md)
- [docs/03 · Kế hoạch & màn hình](docs/03-ke-hoach.md)

Mặt hàng (vật tư, bán thành phẩm, thành phẩm) và **tồn kho theo lô**; **định mức BOM có phiên bản** (vật tư +
tuyến công đoạn); công đoạn, máy và năng lực; **kế hoạch** và kiểm vật tư; **lệnh sản xuất**: phát lệnh → cấp vật
tư theo lô → ghi sản lượng đạt / lỗi / làm lại, giờ máy, giờ công từng công đoạn → kiểm tra chất lượng → nhập kho
thành phẩm → quyết toán **giá thành thực tế so định mức**; **dở dang**; **truy xuất lô** ngược / xuôi; đơn hàng của
khách, giao hàng theo lô, thu tiền, đối soát ca; báo cáo năng suất, tỷ lệ lỗi, giá thành, lãi gộp; nhật ký ai /
lúc nào / vì sao; xuất Excel; sao lưu.

## Miễn trừ trách nhiệm, điều khoản bổ sung, bảo mật
Phần mềm cung cấp "nguyên trạng", không bảo hành — xem [MIEN-TRU-TRACH-NHIEM.md](MIEN-TRU-TRACH-NHIEM.md),
[DIEU-KHOAN-BO-SUNG.md](DIEU-KHOAN-BO-SUNG.md) (điều khoản bổ sung GPL‑3 Điều 7) và
[SECURITY.md](SECURITY.md). Tác giả chỉ chịu trách nhiệm cho bản chính thức trên kho mã này.
