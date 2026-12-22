// SPDX-License-Identifier: GPL-3.0-or-later
// Xuất Excel danh sách đơn hằng ngày, cất cạnh bản sao lưu (tùy chọn trong Cài đặt › Dữ liệu, mặc định bật).
// File Excel đọc được bằng Excel/Google Sheets mà không cần phần mềm: phòng khi máy hỏng hoặc cần đối chiếu nhanh.
//
// KHUÔN CHUNG cho các app HOLO (bản mẫu: HOLO POS): phần riêng của từng ngành chỉ là hàm dailyOrderSheets() bên dưới
// (đơn là gì, cột nào). Phần còn lại (lịch xuất, tên file, giữ 5 bản, tải về) giữ nguyên.
// App này chưa có thư mục sao lưu ngoài nên file chỉ nằm trong <thư mục sao lưu>/excel/.
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import type { AppContext } from '../core/context.ts';
import { backupOptions } from '../core/backup.ts';
import { badRequest, notFound } from '../core/errors.ts';
import type { Row } from '../db/database.ts';
import { dayStartMs } from './reports.ts';
import { getShop, shopDay } from './shop.ts';

/** Số file Excel giữ lại. */
export const ORDERS_EXCEL_KEEP = 5;
/** Khi máy tắt nhiều ngày, lúc bật lại xuất bù tối đa từng này ngày gần nhất. */
const CATCH_UP_DAYS = ORDERS_EXCEL_KEEP;
const PREFIX = 'DonHang_';
const NAME_RE = /^DonHang_\d{4}-\d{2}-\d{2}\.xlsx$/;
const SETTING = 'backupOrdersExcel';
const META_LAST = 'orders_excel_last_day';

export interface SheetColumn {
  key: string;
  header: string;
  type?: 'text' | 'money' | 'number' | 'datetime';
}
export interface Sheet {
  title: string;
  columns: SheetColumn[];
  rows: Record<string, string | number | null | undefined>[];
}

export function ordersExcelEnabled(ctx: AppContext): boolean {
  return ctx.getSetting<boolean>(SETTING, true);
}
export function setOrdersExcelEnabled(ctx: AppContext, on: boolean): void {
  ctx.setSetting(SETTING, on);
}

export function ordersExcelDir(ctx: AppContext): string {
  const d = path.join(backupOptions(ctx.opts.dataDir).dir, 'excel');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

const fileName = (day: string) => `${PREFIX}${day}.xlsx`;
/** Cộng / trừ ngày trên lịch (yyyy-mm-dd), không phụ thuộc múi giờ. */
const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
};
/** Khoảng [00:00, 24:00) của một ngày theo múi giờ của xưởng. */
function dayRange(ctx: AppContext, day: string): [number, number] {
  const tz = getShop(ctx).timezone || undefined;
  return [dayStartMs(day, tz), dayStartMs(addDays(day, 1), tz)];
}
/** Giờ dạng hh:mm dd/mm/yyyy theo múi giờ của xưởng. */
function fmtTime(ctx: AppContext, ms: number | null | undefined): string {
  if (!ms) return '';
  const tz = getShop(ctx).timezone || undefined;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).formatToParts(ms);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${g('hour')}:${g('minute')} ${g('day')}/${g('month')}/${g('year')}`;
}

/**
 * PHẦN RIÊNG TỪNG APP: các trang tính cho một ngày làm việc của xưởng.
 * HOLO Workshop: Đơn hàng (đơn bán lập trong ngày, cả đơn đã hủy) + Chi tiết đơn (dòng hàng của các đơn đó)
 * + Phiếu giao (phiếu xuất giao trong ngày, kể cả của đơn lập ngày trước) + Lệnh sản xuất (lệnh lập trong ngày).
 */
export function dailyOrderSheets(ctx: AppContext, day: string): Sheet[] {
  const [from, to] = dayRange(ctx, day);
  const soStatus: Record<string, string> = { new: 'Mới', confirmed: 'Đã xác nhận', delivered: 'Đã giao', cancelled: 'Đã hủy' };
  const woStatus: Record<string, string> = { planned: 'Kế hoạch', released: 'Đã phát lệnh', in_progress: 'Đang làm', closed: 'Đã quyết toán', cancelled: 'Đã hủy' };
  const method: Record<string, string> = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', qr: 'Quét QR', card: 'Thẻ' };
  const orders = ctx.db.all<Row>(
    `SELECT s.*, u.full_name AS creator,
            (SELECT COALESCE(SUM(qty * unit_price), 0) FROM ws_so_lines WHERE so_id = s.id) AS subtotal,
            (SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END), 0) FROM ws_so_payments WHERE so_id = s.id) AS paid,
            (SELECT GROUP_CONCAT(DISTINCT method) FROM ws_so_payments WHERE so_id = s.id AND kind = 'payment') AS methods
     FROM ws_sales_orders s LEFT JOIN users u ON u.id = s.created_by
     WHERE s.created_at >= ? AND s.created_at < ? ORDER BY s.created_at`,
    from,
    to,
  );
  const lines = ctx.db.all<Row>(
    `SELECT s.code, s.status, i.code AS item_code, l.name, l.unit, l.qty, l.unit_price, l.delivered_qty
     FROM ws_so_lines l JOIN ws_sales_orders s ON s.id = l.so_id LEFT JOIN ws_items i ON i.id = l.item_id
     WHERE s.created_at >= ? AND s.created_at < ? ORDER BY s.created_at, l.sort`,
    from,
    to,
  );
  const deliveries = ctx.db.all<Row>(
    `SELECT d.*, s.code AS so_code, s.customer_name, u.full_name AS user_name
     FROM ws_deliveries d JOIN ws_sales_orders s ON s.id = d.so_id LEFT JOIN users u ON u.id = d.user_id
     WHERE d.created_at >= ? AND d.created_at < ? ORDER BY d.created_at`,
    from,
    to,
  );
  const wos = ctx.db.all<Row>(
    `SELECT w.*, i.code AS item_code, i.name AS item_name, i.unit, s.code AS so_code
     FROM ws_work_orders w JOIN ws_items i ON i.id = w.item_id LEFT JOIN ws_sales_orders s ON s.id = w.so_id
     WHERE w.created_at >= ? AND w.created_at < ? ORDER BY w.created_at`,
    from,
    to,
  );
  const items = (json: string) => {
    try {
      return (JSON.parse(json) as { name: string; qty: number; unit: string }[]).map((l) => `${l.name} × ${l.qty} ${l.unit}`).join(', ');
    } catch {
      return '';
    }
  };
  return [
    {
      title: 'Đơn hàng',
      columns: [
        { key: 'code', header: 'Số đơn' },
        { key: 'createdAt', header: 'Giờ lập', type: 'datetime' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'phone', header: 'Điện thoại' },
        { key: 'dueAt', header: 'Hẹn giao', type: 'datetime' },
        { key: 'subtotal', header: 'Tiền hàng', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'total', header: 'Tổng tiền', type: 'money' },
        { key: 'paid', header: 'Đã thu', type: 'money' },
        { key: 'debt', header: 'Còn nợ', type: 'money' },
        { key: 'methods', header: 'Hình thức' },
        { key: 'creator', header: 'Người lập' },
        { key: 'note', header: 'Ghi chú / lý do hủy' },
      ],
      rows: orders.map((o) => {
        const total = Math.max(0, o.subtotal - o.discount);
        return {
          code: o.code,
          createdAt: fmtTime(ctx, o.created_at),
          status: soStatus[o.status] ?? o.status,
          customer: o.customer_name,
          phone: o.customer_phone,
          dueAt: fmtTime(ctx, o.due_at),
          subtotal: o.subtotal,
          discount: o.discount,
          total,
          paid: o.paid,
          debt: o.status === 'cancelled' ? 0 : Math.max(0, total - o.paid),
          methods: String(o.methods ?? '')
            .split(',')
            .filter(Boolean)
            .map((m) => method[m] ?? m)
            .join(', '),
          creator: o.creator ?? '',
          note: o.status === 'cancelled' ? o.cancel_reason : [o.note, o.discount_reason].filter(Boolean).join(' · '),
        };
      }),
    },
    {
      title: 'Chi tiết đơn',
      columns: [
        { key: 'code', header: 'Số đơn' },
        { key: 'itemCode', header: 'Mã hàng' },
        { key: 'name', header: 'Tên hàng' },
        { key: 'unit', header: 'Đơn vị' },
        { key: 'qty', header: 'Số lượng', type: 'number' },
        { key: 'price', header: 'Đơn giá', type: 'money' },
        { key: 'amount', header: 'Thành tiền', type: 'money' },
        { key: 'delivered', header: 'Đã giao', type: 'number' },
        { key: 'status', header: 'Trạng thái đơn' },
      ],
      rows: lines.map((l) => ({
        code: l.code,
        itemCode: l.item_code ?? '',
        name: l.name,
        unit: l.unit,
        qty: l.qty,
        price: l.unit_price,
        amount: l.qty * l.unit_price,
        delivered: l.delivered_qty,
        status: soStatus[l.status] ?? l.status,
      })),
    },
    {
      title: 'Phiếu giao',
      columns: [
        { key: 'code', header: 'Số phiếu' },
        { key: 'createdAt', header: 'Giờ giao', type: 'datetime' },
        { key: 'soCode', header: 'Số đơn' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'receiver', header: 'Người nhận' },
        { key: 'items', header: 'Hàng giao' },
        { key: 'amount', header: 'Tiền hàng', type: 'money' },
        { key: 'cogs', header: 'Giá vốn', type: 'money' },
        { key: 'user', header: 'Người giao' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: deliveries.map((d) => ({
        code: d.code,
        createdAt: fmtTime(ctx, d.created_at),
        soCode: d.so_code,
        customer: d.customer_name,
        receiver: d.receiver,
        items: items(d.lines_json),
        amount: d.amount,
        cogs: d.cogs,
        user: d.user_name ?? '',
        note: d.note,
      })),
    },
    {
      title: 'Lệnh sản xuất',
      columns: [
        { key: 'code', header: 'Số lệnh' },
        { key: 'createdAt', header: 'Giờ lập', type: 'datetime' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'itemCode', header: 'Mã hàng' },
        { key: 'item', header: 'Sản phẩm' },
        { key: 'unit', header: 'Đơn vị' },
        { key: 'qty', header: 'Số lượng', type: 'number' },
        { key: 'received', header: 'Đã nhập kho', type: 'number' },
        { key: 'planDay', header: 'Ngày kế hoạch' },
        { key: 'soCode', header: 'Theo đơn' },
        { key: 'note', header: 'Ghi chú / lý do hủy' },
      ],
      rows: wos.map((w) => ({
        code: w.code,
        createdAt: fmtTime(ctx, w.created_at),
        status: woStatus[w.status] ?? w.status,
        itemCode: w.item_code,
        item: w.item_name,
        unit: w.unit,
        qty: w.qty,
        received: w.received_qty,
        planDay: String(w.plan_day ?? '').split('-').reverse().join('/'),
        soCode: w.so_code ?? '',
        note: w.status === 'cancelled' ? w.cancel_reason : w.note,
      })),
    },
  ];
}

async function sheetsToXlsx(sheets: Sheet[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.title.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = s.columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.type === 'money' || c.type === 'number' ? 14 : c.type === 'datetime' ? 18 : Math.max(14, c.header.length + 4),
      style: c.type === 'money' ? { numFmt: '#,##0' } : c.type === 'number' ? { numFmt: '#,##0.###' } : {},
    }));
    const h = ws.getRow(1);
    h.font = { bold: true };
    h.eachCell((c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    });
    for (const r of s.rows) ws.addRow(r);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function prune(dir: string): void {
  const files = fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse();
  for (const f of files.slice(ORDERS_EXCEL_KEEP)) fs.rmSync(path.join(dir, f), { force: true });
}

/** Ghi file Excel của một ngày yyyy-mm-dd (ghi đè nếu đã có). Ngày không có đơn thì không tạo file. Trả tên file hoặc null. */
export async function exportOrdersExcel(ctx: AppContext, day: string): Promise<string | null> {
  const sheets = dailyOrderSheets(ctx, day);
  if (sheets.every((s) => s.rows.length === 0)) return null;
  const name = fileName(day);
  const dir = ordersExcelDir(ctx);
  fs.writeFileSync(path.join(dir, name), await sheetsToXlsx(sheets));
  prune(dir);
  return name;
}

/**
 * Gọi định kỳ. Xuất các ngày đã kết thúc (theo múi giờ của xưởng) chưa xuất, tối đa CATCH_UP_DAYS ngày gần nhất.
 * Ngày hôm nay chưa xuất vì còn đang làm.
 */
export async function runDailyOrdersExcel(ctx: AppContext): Promise<string[]> {
  if (!ordersExcelEnabled(ctx)) return [];
  const today = shopDay(ctx);
  const yesterday = addDays(today, -1);
  const last = ctx.getMeta(META_LAST) ?? '';
  if (last >= yesterday) return [];
  const done: string[] = [];
  for (let back = CATCH_UP_DAYS; back >= 1; back--) {
    const day = addDays(today, -back);
    if (day <= last) continue;
    const name = await exportOrdersExcel(ctx, day);
    if (name) done.push(name);
  }
  ctx.setMeta(META_LAST, yesterday);
  return done;
}

/** Kiểm tra mỗi giờ (cùng nhịp sao lưu hằng ngày). */
export function scheduleDailyOrdersExcel(ctx: AppContext, log: (msg: string, err?: unknown) => void): NodeJS.Timeout {
  const tick = () => {
    runDailyOrdersExcel(ctx).then(
      (files) => files.length && log(`orders excel ok: ${files.join(', ')}`),
      (e) => log('daily orders excel failed', e),
    );
  };
  setTimeout(tick, 90_000).unref();
  const t = setInterval(tick, 3600_000);
  t.unref();
  return t;
}

export function listOrdersExcel(ctx: AppContext): { name: string; size: number; createdAt: number }[] {
  const dir = ordersExcelDir(ctx);
  return fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse()
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { name: f, size: st.size, createdAt: st.mtimeMs };
    });
}

export function readOrdersExcel(ctx: AppContext, name: string): Buffer {
  if (!NAME_RE.test(name)) throw badRequest('Tên file không hợp lệ');
  const f = path.join(ordersExcelDir(ctx), name);
  if (!fs.existsSync(f)) throw notFound('File');
  return fs.readFileSync(f);
}
