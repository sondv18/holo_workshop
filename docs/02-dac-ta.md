# 02 · Đặc tả nghiệp vụ và kỹ thuật — HOLO Workshop

Tiền lưu **số nguyên đồng**. Tồn kho lưu **phần nghìn đơn vị** (số nguyên: 1,5 m = 1500). Số lượng lệnh sản xuất
và đơn hàng là số nguyên (cái, bộ…). Thời gian chuẩn lưu **giây / sản phẩm**. Thời gian lưu **mili-giây UTC**,
hiển thị theo giờ máy. **Ngày làm việc** theo múi giờ của xưởng (Cài đặt → Múi giờ; trống = giờ máy) — dùng cho
mã trong ngày, ngày kế hoạch, báo cáo theo kỳ.

Nguyên tắc chung: máy chủ luôn tự tính lại tiền và kiểm quyền; mọi thao tác ghi có `client_key` để bấm hai lần /
mất mạng gửi lại **không tạo trùng**; sửa, hủy, giảm giá, hoàn tiền, cấp vượt định mức, phát lệnh khi thiếu vật
tư, hủy / kiểm kê kho **bắt buộc lý do** và ghi nhật ký (ai, lúc nào, vì sao).

---

# A. Nghiệp vụ

## A1. Mặt hàng & kho theo lô (`ws_items`, `ws_lots`, `ws_moves`)
- Một bảng mặt hàng cho cả ba loại: `material` vật tư (mua về), `semi` bán thành phẩm, `finished` thành phẩm. Mã
  không trùng (không phân biệt hoa thường), đơn vị, giá định mức, giá bán (thành phẩm), tồn tối thiểu, hạn dùng
  lô (ngày, 0 = không theo dõi), ngừng dùng.
- **Tồn chỉ nằm ở lô.** Lô có mã `LOyyMMddNNNN`, số lô nhà cung cấp, nhà cung cấp, đơn giá, hạn dùng, lệnh tạo ra
  lô (nếu là lô thành phẩm / bán thành phẩm). Không lô nào âm.
- Phát sinh kho (`ws_moves`): nhập mua, cấp cho lệnh, trả về kho, nhập thành phẩm, giao khách, hủy / phế liệu,
  kiểm kê. Mỗi dòng ghi lô, số lượng có dấu, đơn giá, chứng từ, người ghi, lý do.

## A2. Định mức BOM có phiên bản (`ws_boms`, `ws_bom_lines`, `ws_bom_ops`)
- Mỗi bán thành phẩm / thành phẩm có nhiều phiên bản `v1, v2…`: `draft` bản nháp → `active` đang áp dụng →
  `archived` ngừng áp dụng. Mỗi sản phẩm chỉ một bản `active`.
- Dòng vật tư: thành phần (vật tư hoặc bán thành phẩm) × số lượng cho 1 sản phẩm. Tuyến công đoạn: các công đoạn
  theo thứ tự, mỗi công đoạn có thời gian chuẩn (giây / sản phẩm).
- Giá thành định mức = Σ vật tư × giá định mức + Σ thời gian chuẩn × (chi phí giờ máy bình quân của công đoạn + đơn giá giờ công); tự cập
  nhật vào giá định mức của sản phẩm khi áp dụng.

## A3. Công đoạn, máy và năng lực (`ws_stages`, `ws_machines`)
- Công đoạn: mã, tên, thứ tự, năng lực khai tay (phút / ngày, dùng khi không có máy), đơn giá giờ công, cờ **kiểm
  tra chất lượng**. Máy: mã, tên, công đoạn, giờ chạy / ngày, chi phí giờ máy, trạng thái `active` / `maintenance`
  / `retired`.
- Năng lực công đoạn = tổng giờ chạy / ngày của các máy đang dùng; không có máy thì theo năng lực khai tay.

## A4. Lệnh sản xuất (`ws_work_orders`, `ws_wo_materials`, `ws_wo_ops`, `ws_op_reports`, `ws_wo_events`)
```
planned (kế hoạch) → released (đã phát) → in_progress (đang sản xuất) → closed (đã quyết toán)
                                                           ↘ cancelled (đã hủy)
```
- Mã `LSyyMMddNNNN`; sản phẩm × số lượng, ngày kế hoạch, hạn hoàn thành, nguồn (đơn hàng / lập tay). Lúc lập, **chốt
  BOM đang áp dụng**: vật tư cần (= định mức × số lượng) và tuyến công đoạn được chép vào lệnh.
- **Phát lệnh** kiểm vật tư còn dùng được; thiếu → 409 `SHORTAGE` kèm danh sách; người có `stock.override` phát được
  nếu ghi lý do.
- **Cấp vật tư** theo lô: lô hết hạn trước rồi lô nhập trước, bỏ lô đã hết hạn; chọn lô tay được. Cấp vượt định
  mức phải có lý do. **Trả vật tư** thừa về đúng lô đã cấp.
- **Ghi sản lượng** theo công đoạn: đạt / lỗi (phế) / làm lại, phút máy, phút công, máy, ghi chú. Số chờ ở công đoạn
  đầu = số lượng lệnh; công đoạn sau nhận số đạt của công đoạn trước. Làm lại ở lại công đoạn đó.
- **Nhập kho thành phẩm** từ số đạt ở công đoạn cuối, sinh lô với giá định mức.
- **Quyết toán**: chi phí thực tế = vật tư theo giá lô đã cấp − trả + phút máy × chi phí giờ máy + phút công ×
  đơn giá giờ công; giá thực tế / sản phẩm cập nhật vào các lô đã nhập; chênh lệch so định mức. Sau quyết toán khóa.
- **Dở dang** = chi phí đã đổ vào các lệnh chưa quyết toán.

## A5. Đơn hàng (`ws_sales_orders`, `ws_so_lines`, `ws_so_payments`, `ws_deliveries`, `ws_so_events`)
- Mã `DHyyMMddNNNN`; khách, điện thoại, địa chỉ, hẹn giao, dòng thành phẩm × số lượng × đơn giá, giảm giá có lý do.
- `new` → `confirmed` → `delivered`; `cancelled`. **Lập lệnh cho phần thiếu**: số thiếu = đặt − đã giao − tồn
  thành phẩm − số đang có lệnh. **Giao hàng** (phiếu `PGyyMMddNNNN`) lấy từ lô thành phẩm nhập trước; in phiếu giao.
- **Thu / hoàn tiền** (tiền mặt, chuyển khoản, thẻ) cộng vào ca đang mở.

## A6. Truy xuất lô
Từ mã lô, mã lệnh hoặc mã phiếu giao: **ngược** — lô thành phẩm ← lệnh ← lô vật tư / bán thành phẩm đã cấp ← nhà
cung cấp, số lô nhà cung cấp (đệ quy qua bán thành phẩm); **xuôi** — lô vật tư → lệnh đã dùng → lô thành phẩm →
phiếu giao → khách hàng.

## A7. Quy tắc nghiệp vụ (mã BR)
| Mã | Tình huống | Xử lý |
|---|---|---|
| BR-W01 | Mặt hàng | Mã không trùng; vật tư mua về không có định mức, không lập lệnh |
| BR-W02 | Phân quyền | Máy chủ kiểm quyền theo vai trò cho mọi thao tác |
| BR-W03 | Tồn kho | Không lô nào âm |
| BR-W04 | Chọn lô | Lô hết hạn trước rồi nhập trước; bỏ lô đã hết hạn |
| BR-W05 | Hủy / kiểm kê | Bắt buộc lý do, ghi nhật ký |
| BR-W06 | Sửa định mức | Chỉ sửa bản nháp; bản đang áp dụng phải tạo phiên bản mới |
| BR-W07 | Áp dụng bản mới | Bản cũ ngừng áp dụng, giá định mức cập nhật, lệnh đã lập giữ BOM cũ |
| BR-W08 | Định mức vòng | Không cho sản phẩm tự chứa mình, trực tiếp hay gián tiếp |
| BR-W09 | Lập lệnh | Cần định mức đang áp dụng; vật tư cần và tuyến công đoạn chốt vào lệnh |
| BR-W10 | Phát lệnh | Thiếu vật tư thì chặn; có quyền và lý do thì vẫn phát |
| BR-W11 | Cấp vật tư | Theo lô; cấp vượt định mức phải có lý do |
| BR-W12 | Trả vật tư | Về đúng lô đã cấp, không trả quá số đang ở lệnh |
| BR-W13 | Sản lượng | Đạt + lỗi không vượt số đang chờ ở công đoạn; công đoạn sau nhận số đạt của công đoạn trước |
| BR-W14 | Lỗi / làm lại | Phải ghi lý do; công đoạn kiểm tra chất lượng cần quyền `qc.check` |
| BR-W15 | Nhập kho | Chỉ từ số đạt ở công đoạn cuối; sinh lô với giá định mức |
| BR-W16 | Quyết toán | Nhập thiếu / còn dở dang phải có lý do; sau quyết toán lệnh khóa |
| BR-W17 | Giá thành | Thực tế so định mức; cập nhật giá lô thành phẩm khi quyết toán |
| BR-W18 | Hủy lệnh | Cần lý do, trả vật tư về lô; lệnh đã nhập kho thì phải quyết toán |
| BR-W19 | Kế hoạch | Vật tư còn cần so với tồn; tải công đoạn so với năng lực |
| BR-W20 | Giá bán | Chốt theo giá bán; đổi giá / giảm giá cần quyền và lý do |
| BR-W21 | Sửa đơn | Bắt buộc lý do; đơn đã giao không sửa được |
| BR-W22 | Lập lệnh từ đơn | Số thiếu = đặt − đã giao − tồn − đang có lệnh |
| BR-W23 | Thu / hoàn tiền | Thu không vượt số còn phải thu; hoàn cần quyền và lý do |
| BR-W24 | Giao hàng | Từ lô thành phẩm; không quá số phải giao; kho thiếu thì chặn; giao đủ thì đóng đơn |
| BR-W25 | Hủy đơn | Chỉ khi chưa giao; đã thu thì hoàn trước; lệnh còn kế hoạch hủy theo |
| BR-W26 | Truy xuất lô | Ngược tới lô vật tư và nhà cung cấp, xuôi tới khách hàng đã nhận |
| BR-W27 | Báo cáo | Năng suất, tỷ lệ lỗi, công suất máy, giá thành, dở dang, lãi gộp; xuất Excel |
| BR-W28 | Ca thu tiền | Tiền mặt dự kiến = đầu ca + thu − hoàn; ghi chênh lệch |
| BR-W29 | Chống trùng | Cùng `client_key` không tạo trùng lệnh, cấp vật tư, sản lượng, đơn, khoản thu, phiếu giao |
| BR-W30 | Nhật ký | Ghi người, thời điểm, lý do; nhân viên không xem được nhật ký |

Mỗi mã có kiểm thử mang tên mã trong `tests/workshop.test.ts`.

---

# B. Kiểm soát chung

| Yêu cầu | Cách làm |
|---|---|
| Phân quyền theo vai trò | Chủ xưởng (toàn quyền), Quản lý (trừ cài đặt xưởng, tài khoản), Kế hoạch sản xuất, Thủ kho, Tổ trưởng / công nhân, Kiểm tra chất lượng, Kinh doanh / thu ngân — bảng quyền ở `packages/shared/src/roles.ts`; máy chủ kiểm mọi lệnh |
| Ai / lúc nào / vì sao | Sửa, hủy, giảm giá, thanh toán, hoàn tiền, cấp vượt, phát lệnh khi thiếu, hủy / kiểm kê kho, áp dụng định mức ghi `audit_log`; màn *Nhật ký thao tác* lọc theo loại, xuất Excel; đơn và lệnh có lịch sử riêng |
| Chống bấm trùng | `client_key` trên mọi thao tác ghi |
| Tìm kiếm, lọc | Đơn theo trạng thái / trễ / còn nợ / mã, tên, điện thoại; lệnh theo trạng thái / sản phẩm; lô theo mặt hàng, mã, số lô nhà cung cấp; sổ kho theo loại phát sinh |
| Xuất Excel | Báo cáo xưởng, nhật ký thao tác |
| Sao lưu | Tự sao lưu hằng ngày + sao lưu thủ công, giữ N bản (`ws-<thời điểm>-<lý do>.db`) |
| Đối soát cuối ca | Tiền mặt dự kiến gồm thu / hoàn của đơn hàng; số khoản thu, hoàn, phiếu giao trong ca |

# C. Kỹ thuật
Realtime qua SSE (`catalog`, `stock`, `production`, `orders`, `shift`). Ghi dữ liệu trong transaction (lồng nhau
bằng savepoint). Fastify 5 + `node:sqlite`; React 19 + Vite + Tailwind 4; `@workshop/shared`. Migration chỉ thêm mới
— phần xưởng ở `0002_workshop`: `ws_items`, `ws_lots`, `ws_moves`, `ws_stages`, `ws_machines`, `ws_boms`,
`ws_bom_lines`, `ws_bom_ops`, `ws_work_orders`, `ws_wo_materials`, `ws_wo_ops`, `ws_op_reports`, `ws_wo_events`,
`ws_sales_orders`, `ws_so_lines`, `ws_so_payments`, `ws_deliveries`, `ws_so_events` (+ các bảng khuôn: `users`,
`sessions`, `audit_log`, `idempotency`, `shifts`, `settings`…).
