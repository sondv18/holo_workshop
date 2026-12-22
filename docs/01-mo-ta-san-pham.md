# 01 · Mô tả sản phẩm — HOLO Workshop

**HOLO Workshop** — phần mềm quản lý **xưởng sản xuất nhỏ**: khai báo vật tư, bán thành phẩm, thành phẩm;
lập **định mức (BOM) có phiên bản** gồm vật tư và tuyến công đoạn; quản lý công đoạn, máy và năng lực; lập kế
hoạch, kiểm vật tư; phát **lệnh sản xuất**, cấp vật tư theo lô, ghi sản lượng đạt / lỗi / làm lại, giờ máy, giờ
công; kiểm tra chất lượng; nhập kho thành phẩm; **truy xuất lô**; so **giá thành thực tế với định mức**; theo dõi
**dở dang**; nhận đơn của khách, giao hàng, thu tiền.

Hướng đến xưởng 5–50 người: xưởng mộc nội thất, may gia công, cơ khí, bao bì, đồ nhựa / gia dụng, làm theo đơn
hoặc làm sẵn để bán. Thuộc bộ HOLO: chạy **offline trên một máy Windows** hoặc **trên VPS** (nhiều máy, điện
thoại qua mạng), giao diện Việt / Anh, sáng / tối, mã nguồn mở GPL-3.0-or-later.

## Khác cửa hàng bán thuần
| Nghiệp vụ | Cửa hàng | Xưởng sản xuất |
|---|---|---|
| Hàng bán | Mua về bán lại | **Làm ra** từ vật tư qua nhiều công đoạn |
| Định mức | Không có | **BOM có phiên bản**: vật tư + tuyến công đoạn + thời gian chuẩn |
| Kho | Theo mặt hàng | **Theo lô**: lô vật tư của nhà cung cấp, lô thành phẩm của lệnh |
| Sản xuất | Không có | **Lệnh sản xuất**: phát lệnh, cấp vật tư, sản lượng từng công đoạn, lỗi, làm lại |
| Giá vốn | Giá nhập | **Giá thành** = vật tư theo giá lô + giờ máy + giờ công, so định mức |

## Lõi nghiệp vụ
1. **Mặt hàng & kho** — vật tư / bán thành phẩm / thành phẩm, đơn vị, tồn tối thiểu, hạn dùng lô; nhập kho có
   số lô nhà cung cấp; hủy, kiểm kê có lý do; sổ kho.
2. **Định mức (BOM)** — mỗi thành phẩm / bán thành phẩm có nhiều phiên bản; chỉ một bản đang áp dụng; bản nháp
   sửa được, bản đã áp dụng phải tạo phiên bản mới; chặn định mức vòng; giá thành định mức tự tính.
3. **Công đoạn & máy** — công đoạn có năng lực khai tay hoặc theo máy (giờ chạy / ngày), chi phí giờ máy, công
   đoạn kiểm tra chất lượng; máy có trạng thái hoạt động / bảo trì / ngừng.
4. **Kế hoạch** — vật tư còn cần cho các lệnh đang mở so với tồn; tải công đoạn so với năng lực.
5. **Lệnh sản xuất** — chốt BOM lúc lập; phát lệnh kiểm vật tư (thiếu thì chặn, có quyền thì phát kèm lý do);
   cấp vật tư theo lô (hạn gần trước rồi nhập trước), cấp vượt có lý do, trả vật tư thừa; ghi sản lượng từng
   công đoạn; nhập kho thành phẩm thành lô; quyết toán giá thực tế; hủy có lý do.
6. **Đơn hàng** — đơn của khách, lập lệnh cho phần thiếu, giao từ lô thành phẩm, thu / hoàn tiền vào ca.
7. **Truy xuất & báo cáo** — lô thành phẩm làm từ lô vật tư nào, giao cho khách nào; năng suất, tỷ lệ lỗi, công
   suất máy, giá thành, dở dang, lãi gộp; xuất Excel.

## Kiểm soát chung
Phân quyền 7 vai trò (chủ xưởng, quản lý, kế hoạch, thủ kho, tổ trưởng / công nhân, kiểm tra chất lượng, kinh
doanh / thu ngân); nhật ký ai / lúc nào / vì sao cho sửa, hủy, giảm giá, thanh toán; chống bấm trùng bằng
`clientKey`; tìm kiếm, lọc; xuất Excel; sao lưu tự động; đối soát cuối ca.
