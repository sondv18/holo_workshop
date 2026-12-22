// SPDX-License-Identifier: GPL-3.0-or-later
// Excel đơn hàng hằng ngày: tùy chọn sao lưu, mặc định bật, giữ 5 bản gần nhất.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../apps/server/src/core/context.ts';
import { exportOrdersExcel, ordersExcelDir, runDailyOrdersExcel } from '../apps/server/src/app/ordersExcel.ts';
import { Client, makeApp, setupOwner } from './helpers.ts';

const DAY = 86_400_000;
// exceljs là phụ thuộc của apps/server, nạp từ đó để đọc lại file đã xuất.
const ExcelJS = createRequire(new URL('../apps/server/package.json', import.meta.url))('exceljs') as typeof import('exceljs');
let seq = 0;
const key = () => `k${++seq}-${Math.random().toString(36).slice(2)}`;
let tmp: string;
let app: FastifyInstance;
let ctx: AppContext;
let c: Client;
// 10:00 ngày 14/12/2026 giờ Việt Nam; đồng hồ nhích 1 giây mỗi lần đọc
let clock = Date.UTC(2026, 11, 14, 3, 0, 0);

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-xl-'));
  process.env.WS_BACKUP_DIR = tmp;
  clock = Date.UTC(2026, 11, 14, 3, 0, 0);
  ({ app, ctx } = await makeApp());
  ctx.opts.now = () => (clock += 1000);
  ctx.setSetting('shop', { timezone: 'Asia/Ho_Chi_Minh' });
  c = await setupOwner(app);
});
afterEach(async () => {
  await app.close();
  delete process.env.WS_BACKUP_DIR;
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Một đơn 3 cái × 20.000 thu 25.000 tiền mặt, một đơn bị hủy, một lệnh sản xuất. */
async function makeDay() {
  const st = await c.ok<{ id: string }>('POST', '/stages', { code: 'S1', name: 'Gia công', sort: 1, laborRate: 36000 });
  const a = await c.ok<{ id: string }>('POST', '/items', { code: 'A', name: 'Gỗ thông', kind: 'material', unit: 'kg', stdCost: 10000 });
  const f = await c.ok<{ id: string }>('POST', '/items', { code: 'F', name: 'Ghế gỗ', kind: 'finished', unit: 'cái', salePrice: 20000 });
  const bom = await c.ok<{ id: string }>('POST', '/boms', { itemId: f.id, lines: [{ componentId: a.id, qtyMilli: 500 }], ops: [{ stageId: st.id, stdSec: 60 }] });
  await c.ok('POST', `/boms/${bom.id}/activate`);
  const o = await c.ok<{ id: string; code: string }>('POST', '/sales-orders', { clientKey: key(), customerName: 'Công ty X', dueAt: ctx.now() + 5 * DAY, lines: [{ itemId: f.id, qty: 3 }] });
  await c.ok('POST', `/sales-orders/${o.id}/payments`, { clientKey: key(), method: 'cash', amount: 25000 });
  const x = await c.ok<{ id: string }>('POST', '/sales-orders', { clientKey: key(), customerName: 'Khách Y', dueAt: ctx.now() + DAY, lines: [{ itemId: f.id, qty: 1 }] });
  await c.ok('POST', `/sales-orders/${x.id}/cancel`, { reason: 'Khách đổi ý' });
  await c.ok('POST', '/work-orders', { clientKey: key(), itemId: f.id, qty: 4, planDay: '2026-12-15' });
  return o;
}

describe('Excel đơn hàng hằng ngày', () => {
  it('mặc định bật; hôm nay chưa xuất, qua ngày thì xuất đúng 1 file có số liệu đúng; chạy lại không xuất trùng', async () => {
    expect((await c.ok('GET', '/backups/orders-excel')).enabled).toBe(true);
    const o = await makeDay();
    expect(await runDailyOrdersExcel(ctx)).toEqual([]); // ngày đang làm chưa xuất
    clock += DAY;
    expect(await runDailyOrdersExcel(ctx)).toEqual(['DonHang_2026-12-14.xlsx']);
    expect(await runDailyOrdersExcel(ctx)).toEqual([]);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(ordersExcelDir(ctx), 'DonHang_2026-12-14.xlsx'));
    const orders = wb.getWorksheet('Đơn hàng')!;
    expect(orders.rowCount).toBe(3);
    const r = orders.getRow(2);
    expect(r.getCell(1).value).toBe(o.code);
    expect(r.getCell(2).value).toMatch(/^10:00 14\/12\/2026$/);
    expect(r.getCell(3).value).toBe('Mới');
    expect(r.getCell(9).value).toBe(60000); // Tổng tiền
    expect(r.getCell(10).value).toBe(25000); // Đã thu
    expect(r.getCell(11).value).toBe(35000); // Còn nợ
    expect(r.getCell(12).value).toBe('Tiền mặt');
    expect(orders.getRow(3).getCell(3).value).toBe('Đã hủy');
    expect(orders.getRow(3).getCell(14).value).toBe('Khách đổi ý');
    expect(orders.getColumn(9).numFmt).toBe('#,##0');
    const lines = wb.getWorksheet('Chi tiết đơn')!;
    expect(lines.rowCount).toBe(3);
    expect(lines.getRow(2).getCell(3).value).toBe('Ghế gỗ');
    expect(lines.getRow(2).getCell(5).value).toBe(3);
    const wo = wb.getWorksheet('Lệnh sản xuất')!;
    expect(wo.rowCount).toBe(2);
    expect(wo.getRow(2).getCell(7).value).toBe(4);
    expect(wb.getWorksheet('Phiếu giao')!.rowCount).toBe(1); // chỉ dòng tiêu đề
  });

  it('API liệt kê và tải về; người không có quyền cài đặt bị chặn; tên file lạ bị chặn', async () => {
    await makeDay();
    clock += DAY;
    await runDailyOrdersExcel(ctx);
    c = new Client(app);
    await c.login('owner', 'owner12345'); // phiên cũ có thể hết hạn sau khi đồng hồ qua ngày
    const list = await c.ok('GET', '/backups/orders-excel');
    expect(list.keep).toBe(5);
    expect(list.items.map((f: { name: string }) => f.name)).toEqual(['DonHang_2026-12-14.xlsx']);
    const dl = await c.req('GET', '/backups/orders-excel/DonHang_2026-12-14.xlsx/download');
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['content-type']).toContain('spreadsheetml');
    expect((await c.req('GET', '/backups/orders-excel/..%2Fws.db/download')).statusCode).toBe(422);
    // Mật khẩu chỉ dùng trong test (cơ sở dữ liệu tạm trong bộ nhớ)
    await c.ok('POST', '/users', { username: 'quanly', fullName: 'Quản lý', role: 'manager', password: 'manager-test-1' });
    const m = new Client(app);
    await m.login('quanly', 'manager-test-1');
    expect((await m.req('GET', '/backups/orders-excel')).statusCode).toBe(403);
    expect((await m.req('GET', '/backups/orders-excel/DonHang_2026-12-14.xlsx/download')).statusCode).toBe(403);
    expect((await m.req('PUT', '/backups/orders-excel', { enabled: false })).statusCode).toBe(403);
  });

  it('giữ 5 bản gần nhất, không xóa file khác', async () => {
    await makeDay();
    const dir = ordersExcelDir(ctx);
    for (let d = 1; d <= 6; d++) fs.writeFileSync(path.join(dir, `DonHang_2026-12-0${d}.xlsx`), 'x');
    fs.writeFileSync(path.join(dir, 'ghi-chu.txt'), 'không phải file Excel đơn, không được xóa');
    expect(await exportOrdersExcel(ctx, '2026-12-14')).toBe('DonHang_2026-12-14.xlsx');
    const kept = fs.readdirSync(dir).filter((f) => f.startsWith('DonHang_')).sort();
    expect(kept).toEqual(['DonHang_2026-12-03.xlsx', 'DonHang_2026-12-04.xlsx', 'DonHang_2026-12-05.xlsx', 'DonHang_2026-12-06.xlsx', 'DonHang_2026-12-14.xlsx']);
    expect(fs.existsSync(path.join(dir, 'ghi-chu.txt'))).toBe(true);
  });

  it('ngày không có đơn không tạo file; tắt tùy chọn thì không xuất; máy tắt nhiều ngày xuất bù', async () => {
    expect(await exportOrdersExcel(ctx, '2026-12-14')).toBeNull();
    expect((await c.ok('PUT', '/backups/orders-excel', { enabled: false })).enabled).toBe(false);
    expect((await c.ok('GET', '/backups/orders-excel')).enabled).toBe(false);
    await makeDay();
    clock += DAY;
    expect(await runDailyOrdersExcel(ctx)).toEqual([]);
    expect(fs.readdirSync(ordersExcelDir(ctx))).toEqual([]);
    // Bật lại sau 3 ngày máy tắt: xuất bù ngày có đơn (14/12), các ngày trống không tạo file
    ctx.setSetting('backupOrdersExcel', true);
    clock += 3 * DAY;
    expect(await runDailyOrdersExcel(ctx)).toEqual(['DonHang_2026-12-14.xlsx']);
  });
});
