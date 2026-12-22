// SPDX-License-Identifier: GPL-3.0-or-later
// Danh mục vật tư / bán thành phẩm / thành phẩm và KHO THEO LÔ (docs/02-dac-ta.md A1, A2).
// - Tồn của một mặt hàng = tổng còn của các lô; không lô nào âm (BR-W03).
// - Nhập mua / tồn đầu kỳ tạo lô mới với giá vốn riêng; lấy ra theo lô hết hạn trước, rồi lô nhập trước (BR-W04),
//   không lấy lô đã hết hạn.
// - Hủy / phế liệu và kiểm kê theo từng lô, bắt buộc lý do (BR-W05).
// Mọi thao tác ghi có client_key chống gửi trùng.
import type { z } from 'zod';
import type { ItemDto, ItemInput, LotAdjustInput, LotDto, LotQuery, MoveDto, MoveKind, MoveQuery, ReceiptInput } from '@workshop/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Param, Row } from '../../db/database.ts';
import { badRequest, conflict, notFound } from '../../core/errors.ts';
import { uuidv7 } from '../../core/ids.ts';
import { requireAny, requirePerm } from '../perm.ts';
import { shopDay } from '../shop.ts';
import { genCode, nextDailySeq, userName, valueOf } from '../common.ts';
import { dayStartMs } from '../reports.ts';
import { getShop } from '../shop.ts';

// ---------------------------------------------------------------- mặt hàng

const ITEM_SQL = `SELECT i.*,
  COALESCE((SELECT SUM(qty_left_milli) FROM ws_lots l WHERE l.item_id = i.id), 0) AS stock_milli,
  COALESCE((SELECT SUM(qty_left_milli * unit_cost) FROM ws_lots l WHERE l.item_id = i.id), 0) AS value_milli,
  (SELECT id FROM ws_boms b WHERE b.item_id = i.id AND b.status = 'active') AS bom_id,
  (SELECT version FROM ws_boms b WHERE b.item_id = i.id AND b.status = 'active') AS bom_version
  FROM ws_items i`;

function itemDto(r: Row): ItemDto {
  const stock = r.stock_milli as number;
  const value = Math.round((r.value_milli as number) / 1000);
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    kind: r.kind,
    unit: r.unit,
    stockMilli: stock,
    value,
    avgCost: stock > 0 ? Math.round((value * 1000) / stock) : r.std_cost,
    minMilli: r.min_milli,
    low: r.min_milli > 0 && stock < r.min_milli,
    stdCost: r.std_cost,
    salePrice: r.sale_price,
    shelfDays: r.shelf_days,
    note: r.note,
    active: !!r.active,
    activeBomId: r.bom_id ?? null,
    activeBomVersion: r.bom_version ?? null,
  };
}

export function requireItem(ctx: AppContext, id: string): Row {
  const r = ctx.db.get<Row>('SELECT * FROM ws_items WHERE id = ?', id);
  if (!r) throw notFound('Mặt hàng');
  return r;
}

export function getItem(ctx: AppContext, id: string): ItemDto {
  const r = ctx.db.get<Row>(`${ITEM_SQL} WHERE i.id = ?`, id);
  if (!r) throw notFound('Mặt hàng');
  return itemDto(r);
}

export function listItems(ctx: AppContext, actor: Actor, q: { kind?: string; q?: string } = {}): ItemDto[] {
  requireAny(actor, ['production.view', 'order.view', 'catalog.manage']);
  const where: string[] = [];
  const args: Param[] = [];
  if (q.kind) {
    where.push('i.kind = ?');
    args.push(q.kind);
  }
  if (q.q) {
    where.push('(i.name LIKE ? OR i.code LIKE ?)');
    args.push(`%${q.q}%`, `%${q.q}%`);
  }
  return ctx.db.all<Row>(`${ITEM_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.active DESC, i.kind, i.code COLLATE NOCASE`, ...args).map(itemDto);
}

export function saveItem(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof ItemInput>): ItemDto {
  requirePerm(actor, 'catalog.manage');
  const now = ctx.now();
  const iid = id ?? uuidv7();
  ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM ws_items WHERE code = ? COLLATE NOCASE AND id <> ?', i.code, iid)) throw conflict('DUPLICATE', 'Đã có mặt hàng cùng mã');
    if (id) {
      const cur = requireItem(ctx, id);
      if (cur.kind !== i.kind && i.kind === 'material' && ctx.db.get("SELECT 1 FROM ws_boms WHERE item_id = ? AND status <> 'archived'", id))
        throw conflict('HAS_BOM', 'Mặt hàng đang có định mức, không đổi thành vật tư được');
      ctx.db.run(
        'UPDATE ws_items SET code = ?, name = ?, kind = ?, unit = ?, min_milli = ?, std_cost = ?, sale_price = ?, shelf_days = ?, note = ?, active = ?, updated_at = ? WHERE id = ?',
        i.code,
        i.name,
        i.kind,
        i.unit,
        i.minMilli,
        i.stdCost,
        i.salePrice,
        i.shelfDays,
        i.note,
        i.active ? 1 : 0,
        now,
        id,
      );
      ctx.audit(actor, 'item.update', 'item', id, { before: { name: cur.name, stdCost: cur.std_cost, salePrice: cur.sale_price }, after: { name: i.name, stdCost: i.stdCost, salePrice: i.salePrice } });
    } else {
      ctx.db.run(
        'INSERT INTO ws_items(id, code, name, kind, unit, min_milli, std_cost, sale_price, shelf_days, note, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
        iid,
        i.code,
        i.name,
        i.kind,
        i.unit,
        i.minMilli,
        i.stdCost,
        i.salePrice,
        i.shelfDays,
        i.note,
        i.active ? 1 : 0,
        now,
        now,
      );
      ctx.audit(actor, 'item.create', 'item', iid, { code: i.code, name: i.name, kind: i.kind });
    }
  });
  ctx.notify('catalog');
  return getItem(ctx, iid);
}

/** Tồn hiện có (milli) của một mặt hàng, chỉ tính lô còn hạn. */
export function usableStock(ctx: AppContext, itemId: string): number {
  return ctx.db.get<Row>('SELECT COALESCE(SUM(qty_left_milli), 0) AS s FROM ws_lots WHERE item_id = ? AND (expires_at IS NULL OR expires_at > ?)', itemId, ctx.now())!.s as number;
}

// ---------------------------------------------------------------- lô & sổ kho

export function insertLotTx(
  ctx: AppContext,
  actor: Actor | null,
  l: { itemId: string; qtyMilli: number; unitCost: number; source: 'purchase' | 'output' | 'opening'; woId?: string | null; supplier?: string; supplierLot?: string; expiresAt?: number | null; note?: string },
): string {
  const id = uuidv7();
  const day = shopDay(ctx);
  const now = ctx.now();
  const item = requireItem(ctx, l.itemId);
  const expires = l.expiresAt ?? (item.shelf_days > 0 ? now + item.shelf_days * 86_400_000 : null);
  ctx.db.run(
    `INSERT INTO ws_lots(id, code, item_id, qty_in_milli, qty_left_milli, unit_cost, source, wo_id, supplier, supplier_lot, received_at, expires_at, note, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    genCode('LO', day, nextDailySeq(ctx, 'lot', day)),
    l.itemId,
    l.qtyMilli,
    l.qtyMilli,
    l.unitCost,
    l.source,
    l.woId ?? null,
    l.supplier ?? '',
    l.supplierLot ?? '',
    now,
    expires,
    l.note ?? '',
    actor?.userId ?? null,
  );
  return id;
}

export function insertMoveTx(
  ctx: AppContext,
  actor: Actor | null,
  m: { itemId: string; lotId: string; kind: MoveKind; qtyMilli: number; unitCost: number; woId?: string | null; deliveryId?: string | null; reason?: string; clientKey?: string | null },
): number {
  const amount = valueOf(m.qtyMilli, m.unitCost);
  ctx.db.run(
    'INSERT INTO ws_moves(id, item_id, lot_id, kind, qty_milli, unit_cost, amount, wo_id, delivery_id, reason, client_key, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
    uuidv7(),
    m.itemId,
    m.lotId,
    m.kind,
    m.qtyMilli,
    m.unitCost,
    amount,
    m.woId ?? null,
    m.deliveryId ?? null,
    m.reason ?? '',
    m.clientKey ?? null,
    actor?.userId ?? null,
    ctx.now(),
  );
  return amount;
}

/** Cộng / trừ một lô và ghi sổ. Không cho lô âm (BR-W03). Trả về giá trị (có dấu). */
export function moveLotTx(ctx: AppContext, actor: Actor | null, lot: Row, delta: number, m: { kind: MoveKind; woId?: string | null; deliveryId?: string | null; reason?: string; clientKey?: string | null }): number {
  const cur = ctx.db.get<Row>('SELECT qty_left_milli FROM ws_lots WHERE id = ?', lot.id)!.qty_left_milli as number;
  if (cur + delta < 0) throw conflict('LOT_SHORT', `Lô ${lot.code} chỉ còn ${cur / 1000}`);
  ctx.db.run('UPDATE ws_lots SET qty_left_milli = qty_left_milli + ? WHERE id = ?', delta, lot.id);
  return insertMoveTx(ctx, actor, { itemId: lot.item_id, lotId: lot.id, qtyMilli: delta, unitCost: lot.unit_cost, ...m });
}

/**
 * Chọn lô để lấy ra qtyMilli: lô hết hạn trước, rồi lô nhập trước (BR-W04), bỏ lô đã hết hạn.
 * lotId = lấy đúng lô chỉ định. Không đủ thì ném SHORTAGE (409).
 */
export function pickLots(ctx: AppContext, itemId: string, qtyMilli: number, lotId?: string | null): { lot: Row; qty: number }[] {
  const now = ctx.now();
  const item = requireItem(ctx, itemId);
  if (lotId) {
    const lot = ctx.db.get<Row>('SELECT * FROM ws_lots WHERE id = ? AND item_id = ?', lotId, itemId);
    if (!lot) throw badRequest('Lô không đúng mặt hàng');
    if (lot.expires_at && lot.expires_at <= now) throw conflict('LOT_EXPIRED', `Lô ${lot.code} đã hết hạn`);
    if (lot.qty_left_milli < qtyMilli) throw conflict('SHORTAGE', `Lô ${lot.code} không đủ: còn ${lot.qty_left_milli / 1000} ${item.unit}`);
    return [{ lot, qty: qtyMilli }];
  }
  const lots = ctx.db.all<Row>(
    'SELECT * FROM ws_lots WHERE item_id = ? AND qty_left_milli > 0 AND (expires_at IS NULL OR expires_at > ?) ORDER BY COALESCE(expires_at, 9e15), received_at, code',
    itemId,
    now,
  );
  const out: { lot: Row; qty: number }[] = [];
  let need = qtyMilli;
  for (const lot of lots) {
    if (need <= 0) break;
    const take = Math.min(need, lot.qty_left_milli);
    out.push({ lot, qty: take });
    need -= take;
  }
  if (need > 0) {
    const have = qtyMilli - need;
    throw conflict('SHORTAGE', `Không đủ ${item.name}: cần ${qtyMilli / 1000}, còn ${have / 1000} ${item.unit}`, [{ itemId, name: item.name, needMilli: qtyMilli, stockMilli: have }]);
  }
  return out;
}

function lotDto(ctx: AppContext, r: Row): LotDto {
  return {
    id: r.id,
    code: r.code,
    itemId: r.item_id,
    itemCode: r.item_code,
    itemName: r.item_name,
    itemKind: r.item_kind,
    unit: r.unit,
    qtyInMilli: r.qty_in_milli,
    qtyLeftMilli: r.qty_left_milli,
    unitCost: r.unit_cost,
    source: r.source,
    woId: r.wo_id ?? null,
    woCode: r.wo_code ?? '',
    supplier: r.supplier,
    supplierLot: r.supplier_lot,
    receivedAt: r.received_at,
    expiresAt: r.expires_at ?? null,
    expired: !!r.expires_at && r.expires_at <= ctx.now(),
    note: r.note,
  };
}

const LOT_SQL = `SELECT l.*, i.code AS item_code, i.name AS item_name, i.kind AS item_kind, i.unit, w.code AS wo_code
  FROM ws_lots l JOIN ws_items i ON i.id = l.item_id LEFT JOIN ws_work_orders w ON w.id = l.wo_id`;

export function getLot(ctx: AppContext, id: string): LotDto {
  const r = ctx.db.get<Row>(`${LOT_SQL} WHERE l.id = ?`, id);
  if (!r) throw notFound('Lô');
  return lotDto(ctx, r);
}

export function listLots(ctx: AppContext, actor: Actor, q: z.infer<typeof LotQuery>): LotDto[] {
  requireAny(actor, ['production.view', 'stock.manage']);
  const where: string[] = [];
  const args: Param[] = [];
  if (!q.all) where.push('l.qty_left_milli > 0');
  if (q.itemId) {
    where.push('l.item_id = ?');
    args.push(q.itemId);
  }
  if (q.kind) {
    where.push('i.kind = ?');
    args.push(q.kind);
  }
  if (q.q) {
    where.push('(l.code LIKE ? OR i.name LIKE ? OR i.code LIKE ? OR l.supplier_lot LIKE ?)');
    args.push(...Array<string>(4).fill(`%${q.q}%`));
  }
  return ctx.db.all<Row>(`${LOT_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.name, l.received_at DESC LIMIT 1000`, ...args).map((r) => lotDto(ctx, r));
}

/** Nhập kho một lô mua về / tồn đầu kỳ. */
export function receipt(ctx: AppContext, actor: Actor, i: z.infer<typeof ReceiptInput>): LotDto {
  requirePerm(actor, 'stock.manage');
  let lotId = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT lot_id FROM ws_moves WHERE client_key = ?', i.clientKey);
    if (dup) {
      lotId = dup.lot_id;
      return;
    }
    const item = requireItem(ctx, i.itemId);
    if (i.expiresAt !== null && i.expiresAt <= ctx.now()) throw badRequest('Hạn dùng phải sau hôm nay');
    lotId = insertLotTx(ctx, actor, { itemId: i.itemId, qtyMilli: i.qtyMilli, unitCost: i.unitCost, source: i.source, supplier: i.supplier, supplierLot: i.supplierLot, expiresAt: i.expiresAt, note: i.note });
    insertMoveTx(ctx, actor, { itemId: i.itemId, lotId, kind: 'in', qtyMilli: i.qtyMilli, unitCost: i.unitCost, reason: i.supplier || i.note, clientKey: i.clientKey });
    ctx.audit(actor, 'stock.in', 'item', i.itemId, { item: item.name, qty: i.qtyMilli, unitCost: i.unitCost, supplier: i.supplier, supplierLot: i.supplierLot });
  });
  ctx.notify('stock');
  return getLot(ctx, lotId);
}

/** Hủy / phế liệu hoặc kiểm kê một lô — bắt buộc lý do (BR-W05). */
export function adjustLot(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof LotAdjustInput>): LotDto {
  requirePerm(actor, 'stock.manage');
  ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM ws_moves WHERE client_key = ?', i.clientKey)) return;
    const lot = ctx.db.get<Row>('SELECT * FROM ws_lots WHERE id = ?', id);
    if (!lot) throw notFound('Lô');
    if (i.kind === 'scrap' && i.qtyMilli <= 0) throw badRequest('Số lượng phải lớn hơn 0');
    const delta = i.kind === 'scrap' ? -i.qtyMilli : i.qtyMilli - lot.qty_left_milli;
    if (delta === 0) return;
    const amount = moveLotTx(ctx, actor, lot, delta, { kind: i.kind, reason: i.reason, clientKey: i.clientKey });
    ctx.audit(actor, `stock.${i.kind}`, 'lot', id, { lot: lot.code, before: lot.qty_left_milli, delta, amount, reason: i.reason });
  });
  ctx.notify('stock');
  return getLot(ctx, id);
}

export function listMoves(ctx: AppContext, actor: Actor, q: z.infer<typeof MoveQuery>): MoveDto[] {
  requireAny(actor, ['production.view', 'stock.manage']);
  const where: string[] = [];
  const args: Param[] = [];
  const tz = getShop(ctx).timezone || undefined;
  if (q.itemId) {
    where.push('m.item_id = ?');
    args.push(q.itemId);
  }
  if (q.kind) {
    where.push('m.kind = ?');
    args.push(q.kind);
  }
  if (q.from) {
    where.push('m.created_at >= ?');
    args.push(dayStartMs(q.from, tz));
  }
  if (q.to) {
    where.push('m.created_at < ?');
    args.push(dayStartMs(q.to, tz) + 86_400_000);
  }
  const rows = ctx.db.all<Row>(
    `SELECT m.*, i.name AS item_name, i.unit, l.code AS lot_code, w.code AS wo_code, d.code AS delivery_code, l.supplier
     FROM ws_moves m JOIN ws_items i ON i.id = m.item_id JOIN ws_lots l ON l.id = m.lot_id
     LEFT JOIN ws_work_orders w ON w.id = m.wo_id LEFT JOIN ws_deliveries d ON d.id = m.delivery_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY m.created_at DESC, m.id DESC LIMIT ?`,
    ...args,
    q.limit,
  );
  return rows.map((r) => ({
    id: r.id,
    itemId: r.item_id,
    itemName: r.item_name,
    unit: r.unit,
    lotId: r.lot_id,
    lotCode: r.lot_code,
    kind: r.kind,
    qtyMilli: r.qty_milli,
    unitCost: r.unit_cost,
    amount: r.amount,
    refCode: r.wo_code ?? r.delivery_code ?? (r.kind === 'in' ? r.supplier : ''),
    reason: r.reason,
    user: userName(ctx, r.user_id),
    createdAt: r.created_at,
  }));
}
