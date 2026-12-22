// SPDX-License-Identifier: GPL-3.0-or-later
// Truy xuất lô (docs/02-dac-ta.md A7, BR-W26): từ một mã lô / mã lệnh / mã phiếu giao / số lô nhà cung cấp,
//   truy NGƯỢC: lô thành phẩm ← lệnh sản xuất ← các lô vật tư / bán thành phẩm đã cấp (đệ quy) ← nhà cung cấp;
//   truy XUÔI: lô vật tư → các lệnh đã dùng → lô thành phẩm sinh ra (đệ quy) → khách hàng đã nhận (phiếu giao).
import type { TraceDto, TraceNodeDto } from '@workshop/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Row } from '../../db/database.ts';
import { badRequest } from '../../core/errors.ts';
import { requirePerm } from '../perm.ts';

const MAX_DEPTH = 5;

function lotRow(ctx: AppContext, id: string): Row | undefined {
  return ctx.db.get<Row>('SELECT l.*, i.name AS item_name, i.kind AS item_kind, i.unit FROM ws_lots l JOIN ws_items i ON i.id = l.item_id WHERE l.id = ?', id);
}

function node(ctx: AppContext, lot: Row, qtyMilli: number, dir: 'both' | 'back' | 'fwd', depth: number): TraceNodeDto {
  const n: TraceNodeDto = {
    lotId: lot.id,
    lotCode: lot.code,
    itemName: lot.item_name,
    itemKind: lot.item_kind,
    unit: lot.unit,
    qtyMilli,
    qtyInMilli: lot.qty_in_milli,
    qtyLeftMilli: lot.qty_left_milli,
    source: lot.source,
    supplier: lot.supplier,
    supplierLot: lot.supplier_lot,
    receivedAt: lot.received_at,
    madeFrom: null,
    usedIn: [],
    deliveries: [],
  };
  if (depth >= MAX_DEPTH) return n;
  if (dir !== 'fwd' && lot.wo_id) {
    const w = ctx.db.get<Row>('SELECT code FROM ws_work_orders WHERE id = ?', lot.wo_id)!;
    const inputs = ctx.db.all<Row>("SELECT lot_id, -SUM(qty_milli) AS q FROM ws_moves WHERE wo_id = ? AND kind IN ('issue','return') GROUP BY lot_id HAVING q > 0", lot.wo_id);
    n.madeFrom = { woId: lot.wo_id, woCode: w.code, inputs: inputs.map((r) => node(ctx, lotRow(ctx, r.lot_id)!, r.q, 'back', depth + 1)) };
  }
  if (dir !== 'back') {
    const uses = ctx.db.all<Row>(
      "SELECT m.wo_id, w.code, i.name, -SUM(m.qty_milli) AS q FROM ws_moves m JOIN ws_work_orders w ON w.id = m.wo_id JOIN ws_items i ON i.id = w.item_id WHERE m.lot_id = ? AND m.kind IN ('issue','return') GROUP BY m.wo_id HAVING q > 0",
      lot.id,
    );
    n.usedIn = uses.map((u) => ({
      woId: u.wo_id,
      woCode: u.code,
      itemName: u.name,
      qtyMilli: u.q,
      outputs: ctx.db.all<Row>('SELECT id FROM ws_lots WHERE wo_id = ? ORDER BY received_at', u.wo_id).map((o) => {
        const ol = lotRow(ctx, o.id)!;
        return node(ctx, ol, ol.qty_in_milli, 'fwd', depth + 1);
      }),
    }));
    n.deliveries = ctx.db
      .all<Row>(
        "SELECT d.id, d.code, s.code AS so_code, s.customer_name, -SUM(m.qty_milli) AS q, d.created_at FROM ws_moves m JOIN ws_deliveries d ON d.id = m.delivery_id JOIN ws_sales_orders s ON s.id = d.so_id WHERE m.lot_id = ? AND m.kind = 'deliver' GROUP BY d.id ORDER BY d.created_at",
        lot.id,
      )
      .map((d) => ({ deliveryId: d.id, deliveryCode: d.code, soCode: d.so_code, customerName: d.customer_name, qtyMilli: d.q, at: d.created_at }));
  }
  return n;
}

export function trace(ctx: AppContext, actor: Actor, code: string): TraceDto {
  requirePerm(actor, 'production.view');
  const q = code.trim();
  if (!q) throw badRequest('Nhập mã lô, mã lệnh hoặc mã phiếu giao');
  let lots = ctx.db.all<Row>('SELECT id FROM ws_lots WHERE code = ? COLLATE NOCASE', q);
  if (!lots.length) lots = ctx.db.all<Row>('SELECT l.id FROM ws_lots l JOIN ws_work_orders w ON w.id = l.wo_id WHERE w.code = ? COLLATE NOCASE ORDER BY l.received_at', q);
  if (!lots.length) lots = ctx.db.all<Row>("SELECT DISTINCT m.lot_id AS id FROM ws_moves m JOIN ws_deliveries d ON d.id = m.delivery_id WHERE d.code = ? COLLATE NOCASE AND m.kind = 'deliver'", q);
  if (!lots.length) lots = ctx.db.all<Row>('SELECT id FROM ws_lots WHERE supplier_lot = ? COLLATE NOCASE ORDER BY received_at', q);
  return { query: q, roots: lots.slice(0, 20).map((r) => { const l = lotRow(ctx, r.id)!; return node(ctx, l, l.qty_in_milli, 'both', 0); }) };
}
