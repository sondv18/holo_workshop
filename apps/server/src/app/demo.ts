// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ liệu mẫu để dùng thử xưởng: một xưởng đồ gỗ nhỏ với công đoạn, máy, vật tư có tồn đầu theo lô (gỗ có hai lô
// giá khác nhau để thấy lấy lô cũ trước), một bán thành phẩm, ba thành phẩm, định mức BOM v1 đang áp dụng và một đơn
// hàng mới. Tên chung chung, không dùng thương hiệu thật. Chỉ tạo khi danh mục còn trống. Không tạo tài khoản đăng nhập.
import { randomUUID } from 'node:crypto';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { conflict } from '../core/errors.ts';
import { requirePerm } from './perm.ts';
import { receipt, saveItem } from './workshop/stock.ts';
import { saveMachine, saveStage } from './workshop/catalog.ts';
import { activateBom, createBom } from './workshop/bom.ts';
import { createSo } from './workshop/sales.ts';

export function seedDemo(ctx: AppContext, actor: Actor): { ok: true; items: number } {
  requirePerm(actor, 'settings.manage');
  let count = 0;
  ctx.db.tx(() => {
    if ((ctx.db.get<Row>('SELECT COUNT(*) AS n FROM ws_items')!.n as number) > 0) throw conflict('CATALOG_NOT_EMPTY', 'Danh mục đã có dữ liệu, không tạo dữ liệu mẫu');
    const k = () => randomUUID();
    // Công đoạn: đơn giá giờ công (đồng / giờ); KCS là công đoạn kiểm tra chất lượng
    const st: Record<string, string> = {};
    const stage = (code: string, name: string, sort: number, laborRate: number, isQc = false, manualCapacityMin = 0) => {
      st[code] = saveStage(ctx, actor, null, { code, name, sort, laborRate, isQc, manualCapacityMin, active: true }).id;
    };
    stage('CAT', 'Cắt phôi', 10, 40000);
    stage('CHA', 'Bào, chà nhám', 20, 38000);
    stage('LAP', 'Lắp ráp', 30, 42000, false, 960);
    stage('SON', 'Sơn hoàn thiện', 40, 45000);
    stage('KCS', 'Kiểm tra chất lượng', 50, 40000, true, 480);
    stage('DG', 'Đóng gói', 60, 35000, false, 480);
    // Máy: năng lực giờ / ngày, chi phí giờ máy (điện, khấu hao)
    saveMachine(ctx, actor, null, { code: 'M-CUA1', name: 'Máy cưa bàn 1', stageId: st.CAT!, hoursPerDay: 8, ratePerHour: 25000, status: 'active', note: '' });
    saveMachine(ctx, actor, null, { code: 'M-CUA2', name: 'Máy cưa bàn 2', stageId: st.CAT!, hoursPerDay: 8, ratePerHour: 25000, status: 'maintenance', note: 'Chờ thay lưỡi' });
    saveMachine(ctx, actor, null, { code: 'M-CHA1', name: 'Máy chà nhám băng', stageId: st.CHA!, hoursPerDay: 8, ratePerHour: 18000, status: 'active', note: '' });
    saveMachine(ctx, actor, null, { code: 'M-SON1', name: 'Buồng phun sơn', stageId: st.SON!, hoursPerDay: 6, ratePerHour: 30000, status: 'active', note: '' });

    // Mặt hàng
    const it: Record<string, string> = {};
    const item = (code: string, name: string, kind: 'material' | 'semi' | 'finished', unit: string, o: { std?: number; price?: number; min?: number; shelf?: number } = {}) => {
      it[code] = saveItem(ctx, actor, null, { code, name, kind, unit, minMilli: Math.round((o.min ?? 0) * 1000), stdCost: o.std ?? 0, salePrice: o.price ?? 0, shelfDays: o.shelf ?? 0, note: '', active: true }).id;
      count++;
    };
    item('VT-GOTAM', 'Gỗ ghép tấm 18 mm', 'material', 'm2', { std: 320000, min: 10 });
    item('VT-GOTHANH', 'Gỗ thanh 40x40', 'material', 'm', { std: 28000, min: 40 });
    item('VT-VIT', 'Vít gỗ 4 cm', 'material', 'cái', { std: 300, min: 500 });
    item('VT-KEO', 'Keo dán gỗ', 'material', 'kg', { std: 90000, min: 2, shelf: 365 });
    item('VT-SON', 'Sơn PU bóng', 'material', 'lít', { std: 150000, min: 5, shelf: 365 });
    item('VT-NHAM', 'Giấy nhám', 'material', 'tờ', { std: 4000, min: 50 });
    item('VT-THUNG', 'Thùng carton', 'material', 'cái', { std: 12000, min: 20 });
    item('BTP-MATGHE', 'Mặt ghế đã chà nhám', 'semi', 'cái');
    item('TP-GHEDAU', 'Ghế đẩu gỗ', 'finished', 'cái', { price: 450000, min: 5 });
    item('TP-BANTRA', 'Bàn trà gỗ 60x60', 'finished', 'cái', { price: 1200000, min: 2 });
    item('TP-KESACH', 'Kệ sách 3 tầng', 'finished', 'cái', { price: 950000 });

    // Tồn đầu kỳ theo lô (gỗ tấm hai lô giá khác nhau)
    const lot = (code: string, qty: number, unitCost: number, supplier: string, supplierLot: string) =>
      receipt(ctx, actor, { clientKey: k(), itemId: it[code]!, qtyMilli: Math.round(qty * 1000), unitCost, source: 'opening', supplier, supplierLot, expiresAt: null, note: 'Tồn mẫu dùng thử' });
    lot('VT-GOTAM', 12, 300000, 'Nhà cung cấp gỗ A', 'GA-2611');
    lot('VT-GOTAM', 20, 330000, 'Nhà cung cấp gỗ A', 'GA-2612');
    lot('VT-GOTHANH', 150, 28000, 'Nhà cung cấp gỗ B', 'GB-1201');
    lot('VT-VIT', 3000, 300, 'Cửa hàng vật tư C', '');
    lot('VT-KEO', 8, 90000, 'Cửa hàng vật tư C', 'K-0912');
    lot('VT-SON', 20, 150000, 'Đại lý sơn D', 'S-2210');
    lot('VT-NHAM', 200, 4000, 'Cửa hàng vật tư C', '');
    lot('VT-THUNG', 60, 12000, 'Xưởng bao bì E', '');

    // Định mức (cho 1 sản phẩm): thời gian chuẩn tính bằng giây
    const bomOf = (code: string, lines: [string, number][], ops: [string, number][]) => {
      const b = createBom(ctx, actor, { itemId: it[code]!, note: 'Định mức mẫu', lines: lines.map(([c, q]) => ({ componentId: it[c]!, qtyMilli: Math.round(q * 1000) })), ops: ops.map(([s, sec]) => ({ stageId: st[s]!, stdSec: sec })) });
      activateBom(ctx, actor, b.id);
    };
    bomOf('BTP-MATGHE', [['VT-GOTAM', 0.12], ['VT-NHAM', 1]], [['CAT', 240], ['CHA', 300]]);
    bomOf('TP-GHEDAU', [['BTP-MATGHE', 1], ['VT-GOTHANH', 2], ['VT-VIT', 12], ['VT-KEO', 0.05], ['VT-SON', 0.15], ['VT-THUNG', 1]], [['CAT', 300], ['LAP', 900], ['SON', 600], ['KCS', 120], ['DG', 180]]);
    bomOf('TP-BANTRA', [['VT-GOTAM', 0.5], ['VT-GOTHANH', 2.4], ['VT-VIT', 20], ['VT-KEO', 0.1], ['VT-SON', 0.3], ['VT-NHAM', 2], ['VT-THUNG', 1]], [['CAT', 600], ['CHA', 600], ['LAP', 1200], ['SON', 900], ['KCS', 180], ['DG', 300]]);
    bomOf('TP-KESACH', [['VT-GOTAM', 1.1], ['VT-VIT', 24], ['VT-KEO', 0.12], ['VT-SON', 0.4], ['VT-NHAM', 3], ['VT-THUNG', 2]], [['CAT', 900], ['CHA', 900], ['LAP', 1500], ['SON', 1200], ['KCS', 240], ['DG', 420]]);

    // Một đơn hàng mới để thử luồng: xác nhận → lập lệnh → sản xuất → giao
    createSo(ctx, actor, {
      clientKey: k(),
      customerName: 'Khách hàng mẫu',
      customerPhone: '0900000000',
      address: 'Địa chỉ mẫu',
      dueAt: ctx.now() + 5 * 86_400_000,
      discount: 0,
      discountReason: '',
      note: 'Đơn mẫu dùng thử',
      lines: [
        { itemId: it['TP-GHEDAU']!, qty: 10 },
        { itemId: it['TP-BANTRA']!, qty: 2 },
      ],
    });
    ctx.audit(actor, 'demo.seed', null, null, { items: count });
  });
  ctx.notify('catalog', 'stock', 'orders');
  return { ok: true, items: count };
}
