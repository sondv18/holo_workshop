# HOLO Workshop — ghi chú cho Claude

- Phần mềm quản lý xưởng sản xuất nhỏ. **Bản 0.1 = MVP Giai đoạn 1** (`docs/release-notes/v0.1.0.md`); đặc tả ở
  `docs/` (`02-dac-ta.md`: mã BR-W01..BR-W30, mỗi mã có test cùng tên trong `tests/workshop.test.ts`).
- Lõi ở `apps/server/src/app/workshop/`: `stock.ts` (lô, FEFO rồi FIFO, không lô nào âm), `catalog.ts` (mặt hàng,
  công đoạn, máy), `bom.ts` (định mức có phiên bản draft / active / archived, chặn vòng), `production.ts` (lệnh sản
  xuất: phát, cấp / trả vật tư, ghi sản lượng, nhập kho, quyết toán, hủy), `sales.ts` (đơn hàng, lập lệnh cho phần
  thiếu, giao, thu tiền), `trace.ts`, `reports.ts`. Route `http/workshop-routes.ts`; migration `0002_workshop`
  (bảng `ws_*`). DTO ở `packages/shared/src/workshop.ts`.
- **Khuôn cho HOLO Construction / HOLO Farm**: lệnh sản xuất, BOM, giá thành viết gọn, không phụ thuộc đơn hàng —
  `sales.ts` chỉ gọi `insertWoTx` / `cancelWoTx` (nguồn `soId` / `soLineId` tùy chọn). Dùng lại: giữ `stock.ts` + `bom.ts` +
  `production.ts`, thay nguồn lệnh.
- Tên kỹ thuật `WorkshopHoloAI`; tiền tố biến `WS_`; cookie `wssid`; localStorage `ws.`; cổng 48390; repo
  `sondv18/holo_workshop`. Monorepo pnpm: `apps/server` (Fastify 5 + node:sqlite), `apps/web` (React 19 + Vite +
  Tailwind 4), `packages/shared` (`@workshop/shared`).
- Node 26 portable trên máy dev: `export PATH="/d/ai_code/pos_local/.tools/node:$PATH"`; vitest chạy từ gốc
  (`TZ=UTC pnpm exec vitest run tests/workshop.test.ts`).
- Trước khi commit: `pnpm typecheck && pnpm lint && TZ=UTC pnpm test && pnpm build`.
- Tiền lưu số nguyên đồng; tồn kho lưu phần nghìn đơn vị (số nguyên); số lượng lệnh / đơn là số nguyên; thời
  gian chuẩn giây / sản phẩm; thời gian mili-giây UTC. Mọi thao tác ghi có `clientKey`; sửa / hủy / giảm giá /
  hoàn / cấp vượt / phát lệnh khi thiếu bắt buộc lý do + `ctx.audit`. Realtime SSE (`catalog`, `stock`,
  `production`, `orders`, `shift`). Migration chỉ thêm mới.
- i18n: `t('câu Việt')`, tiếng Anh ở `packages/shared/src/i18n/en.ts`; `node scripts/i18n.mjs missing` phải ra 0.
  Tour: `apps/web/src/onboarding/tours/index.ts` + `i18n.en.ts`.
- Giấy phép & miễn trừ bắt buộc (MIEN-TRU-TRACH-NHIEM / DIEU-KHOAN-BO-SUNG / SECURITY + ô đồng ý Thiết lập lần
  đầu). Không nhúng khóa/mật khẩu mặc định vào mã. Không font-weight 800.
