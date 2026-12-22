// SPDX-License-Identifier: GPL-3.0-or-later
// Đơn hàng của khách, lập lệnh từ đơn, giao hàng từ kho thành phẩm theo lô, thu tiền / hoàn tiền, công nợ
// (docs/02-dac-ta.md A6). Giá chốt vào dòng đơn ở máy chủ; sửa / hủy / giảm giá / hoàn tiền bắt buộc lý do.
import type { z } from 'zod';
import type { DeliverInput, DeliveryDto, SoCancelInput, SoDto, SoEditInput, SoInput, SoPaymentInput, SoQuery, SoRowDto, WoRowDto } from '@workshop/shared';
import { roleCan } from '@workshop/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Param, Row } from '../../db/database.ts';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.ts';
import { uuidv7 } from '../../core/ids.ts';
import { requirePerm } from '../perm.ts';
import { getShop, shopDay } from '../shop.ts';
import { genCode, nextDailySeq, userName } from '../common.ts';
import { dayStartMs } from '../reports.ts';
import { moveLotTx, pickLots, requireItem, usableStock } from './stock.ts';
import { activeBom } from './bom.ts';
import { cancelWoTx, insertWoTx, woRow } from './production.ts';

export function requireSo(ctx: AppContext, id: string): Row {
  const s = ctx.db.get<Row>('SELECT * FROM ws_sales_orders WHERE id = ?', id);
  if (!s) throw notFound('Đơn hàng');
  return s;
}

function soEvent(ctx: AppContext, actor: Actor, soId: string, action: string, reason = '', detail = ''): void {
  ctx.db.run('INSERT INTO ws_so_events(id, so_id, action, reason, detail, user_id, created_at) VALUES (?,?,?,?,?,?,?)', uuidv7(), soId, action, reason, detail, actor.userId, ctx.now());
}

function money(ctx: AppContext, s: Row): { subtotal: number; total: number; paid: number; due: number } {
  const subtotal = ctx.db.get<Row>('SELECT COALESCE(SUM(qty * unit_price), 0) AS s FROM ws_so_lines WHERE so_id = ?', s.id)!.s as number;
  const total = Math.max(0, subtotal - s.discount);
  const pay = ctx.db.get<Row>("SELECT COALESCE(SUM(CASE WHEN kind = 'payment' THEN amount ELSE -amount END), 0) AS s FROM ws_so_payments WHERE so_id = ?", s.id)!.s as number;
  return { subtotal, total, paid: pay, due: s.status === 'cancelled' ? 0 : Math.max(0, total - pay) };
}

const isLate = (ctx: AppContext, s: Row) => (s.status === 'new' || s.status === 'confirmed' ? ctx.now() > s.due_at : s.status === 'delivered' && s.delivered_at > s.due_at);

export function deliveryDto(ctx: AppContext, d: Row, so?: Row): DeliveryDto {
  const s = so ?? requireSo(ctx, d.so_id);
  const lines = JSON.parse(d.lines_json) as DeliveryDto['lines'];
  return {
    id: d.id,
    code: d.code,
    soId: s.id,
    soCode: s.code,
    customerName: s.customer_name,
    customerPhone: s.customer_phone,
    address: s.address,
    receiver: d.receiver,
    note: d.note,
    amount: d.amount,
    cogs: d.cogs,
    lines,
    user: userName(ctx, d.user_id),
    createdAt: d.created_at,
  };
}

export function soDto(ctx: AppContext, s: Row, actor?: Actor): SoDto {
  const m = money(ctx, s);
  const showCost = !actor || roleCan(actor.role, 'cost.view');
  const lines = ctx.db.all<Row>('SELECT l.*, i.code FROM ws_so_lines l JOIN ws_items i ON i.id = l.item_id WHERE l.so_id = ? ORDER BY l.sort', s.id).map((l) => {
    const wo = ctx.db.get<Row>(
      "SELECT COALESCE(SUM(CASE WHEN status IN ('planned','released','in_progress') THEN qty - received_qty ELSE 0 END), 0) AS q, COALESCE(SUM(received_qty), 0) AS r FROM ws_work_orders WHERE so_line_id = ? AND status <> 'cancelled'",
      l.id,
    )!;
    return {
      id: l.id,
      itemId: l.item_id,
      code: l.code,
      name: l.name,
      unit: l.unit,
      qty: l.qty,
      unitPrice: l.unit_price,
      amount: l.qty * l.unit_price,
      deliveredQty: l.delivered_qty,
      stockMilli: usableStock(ctx, l.item_id),
      plannedQty: wo.q,
      producedQty: wo.r,
      hasBom: !!activeBom(ctx, l.item_id),
    };
  });
  const deliveries = ctx.db.all<Row>('SELECT * FROM ws_deliveries WHERE so_id = ? ORDER BY created_at', s.id).map((d) => deliveryDto(ctx, d, s));
  const workOrders: WoRowDto[] = ctx.db.all<Row>('SELECT * FROM ws_work_orders WHERE so_id = ? ORDER BY created_at', s.id).map((w) => woRow(ctx, w));
  return {
    id: s.id,
    code: s.code,
    status: s.status,
    customerName: s.customer_name,
    customerPhone: s.customer_phone,
    address: s.address,
    dueAt: s.due_at,
    late: isLate(ctx, s),
    note: s.note,
    lines,
    subtotal: m.subtotal,
    discount: s.discount,
    discountReason: s.discount_reason,
    total: m.total,
    paid: m.paid,
    due: m.due,
    deliveredValue: deliveries.reduce((n, d) => n + d.amount, 0),
    cogs: showCost ? deliveries.reduce((n, d) => n + d.cogs, 0) : 0,
    workOrders,
    payments: ctx.db.all<Row>('SELECT * FROM ws_so_payments WHERE so_id = ? ORDER BY created_at', s.id).map((p) => ({ id: p.id, kind: p.kind, method: p.method, amount: p.amount, ref: p.ref, reason: p.reason, user: userName(ctx, p.user_id), createdAt: p.created_at })),
    deliveries: deliveries.map((d) => ({ ...d, cogs: showCost ? d.cogs : 0 })),
    events: ctx.db.all<Row>('SELECT * FROM ws_so_events WHERE so_id = ? ORDER BY created_at', s.id).map((e) => ({ action: e.action, reason: e.reason, detail: e.detail, user: userName(ctx, e.user_id), createdAt: e.created_at })),
    createdBy: userName(ctx, s.created_by),
    createdAt: s.created_at,
    confirmedAt: s.confirmed_at ?? null,
    deliveredAt: s.delivered_at ?? null,
    cancelReason: s.cancel_reason,
  };
}

function soRow(ctx: AppContext, s: Row): SoRowDto {
  const m = money(ctx, s);
  const lines = ctx.db.all<Row>('SELECT name, qty, delivered_qty FROM ws_so_lines WHERE so_id = ? ORDER BY sort', s.id);
  const q = lines.reduce((n, l) => n + l.qty, 0);
  const d = lines.reduce((n, l) => n + l.delivered_qty, 0);
  return {
    id: s.id,
    code: s.code,
    status: s.status,
    customerName: s.customer_name,
    customerPhone: s.customer_phone,
    dueAt: s.due_at,
    late: isLate(ctx, s),
    summary: lines.map((l) => `${l.name} × ${l.qty}`).join(', '),
    total: m.total,
    paid: m.paid,
    due: m.due,
    deliveredPct: q > 0 ? Math.round((d * 100) / q) : 0,
  };
}

export function listSos(ctx: AppContext, actor: Actor, q: z.infer<typeof SoQuery>): SoRowDto[] {
  requirePerm(actor, 'order.view');
  const where: string[] = [];
  const args: Param[] = [];
  const tz = getShop(ctx).timezone || undefined;
  if (q.status === 'open' || q.status === 'late') where.push("status IN ('new','confirmed')");
  else if (q.status === 'debt') where.push("status <> 'cancelled'");
  else if (q.status !== 'all') {
    where.push('status = ?');
    args.push(q.status);
  }
  if (q.status === 'late') {
    where.push('due_at < ?');
    args.push(ctx.now());
  }
  if (q.from) {
    where.push('due_at >= ?');
    args.push(dayStartMs(q.from, tz));
  }
  if (q.to) {
    where.push('due_at < ?');
    args.push(dayStartMs(q.to, tz) + 86_400_000);
  }
  if (q.q) {
    where.push('(code LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)');
    args.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`);
  }
  const rows = ctx.db.all<Row>(`SELECT * FROM ws_sales_orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY due_at, code LIMIT ?`, ...args, q.limit).map((s) => soRow(ctx, s));
  return q.status === 'debt' ? rows.filter((r) => r.due > 0) : rows;
}

export function getSo(ctx: AppContext, actor: Actor, id: string): SoDto {
  requirePerm(actor, 'order.view');
  return soDto(ctx, requireSo(ctx, id), actor);
}

/** Dòng đơn: chỉ thành phẩm đang dùng; giá = giá bán, khác giá bán cần quyền order.price (BR-W20). */
function resolveLines(ctx: AppContext, actor: Actor, lines: z.infer<typeof SoInput>['lines']) {
  return lines.map((l, n) => {
    const it = requireItem(ctx, l.itemId);
    if (it.kind !== 'finished') throw badRequest(`${it.name} không phải thành phẩm`);
    if (!it.active) throw badRequest(`${it.name} đã ngừng dùng`);
    const price = l.unitPrice ?? it.sale_price;
    if (price !== it.sale_price && !roleCan(actor.role, 'order.price')) throw forbidden('Cần quyền đổi đơn giá');
    return { id: l.id, itemId: it.id, name: it.name, unit: it.unit, qty: l.qty, unitPrice: price, sort: n };
  });
}

function checkDiscount(ctx: AppContext, actor: Actor, i: { discount: number; discountReason: string }, subtotal: number): void {
  if (i.discount <= 0) return;
  if (!roleCan(actor.role, 'order.price')) throw forbidden('Cần quyền giảm giá');
  if (!i.discountReason.trim()) throw badRequest('Nhập lý do giảm giá');
  if (i.discount > subtotal) throw badRequest('Giảm giá lớn hơn giá trị đơn');
}

export function createSo(ctx: AppContext, actor: Actor, i: z.infer<typeof SoInput>): SoDto {
  requirePerm(actor, 'order.create');
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM ws_sales_orders WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    const lines = resolveLines(ctx, actor, i.lines);
    checkDiscount(ctx, actor, i, lines.reduce((n, l) => n + l.qty * l.unitPrice, 0));
    const day = shopDay(ctx);
    const now = ctx.now();
    id = uuidv7();
    ctx.db.run(
      `INSERT INTO ws_sales_orders(id, code, client_key, status, customer_name, customer_phone, address, due_at, discount, discount_reason, note, created_by, created_at, updated_at)
       VALUES (?,?,?,'new',?,?,?,?,?,?,?,?,?,?)`,
      id,
      genCode('DH', day, nextDailySeq(ctx, 'so', day)),
      i.clientKey,
      i.customerName,
      i.customerPhone,
      i.address,
      i.dueAt,
      i.discount,
      i.discountReason,
      i.note,
      actor.userId,
      now,
      now,
    );
    for (const l of lines) ctx.db.run('INSERT INTO ws_so_lines(id, so_id, item_id, name, unit, qty, unit_price, sort) VALUES (?,?,?,?,?,?,?,?)', uuidv7(), id, l.itemId, l.name, l.unit, l.qty, l.unitPrice, l.sort);
    soEvent(ctx, actor, id, 'create');
    if (i.discount > 0) ctx.audit(actor, 'so.discount', 'so', id, { discount: i.discount, reason: i.discountReason });
  });
  ctx.notify('orders');
  return soDto(ctx, requireSo(ctx, id), actor);
}

/** Sửa đơn khi chưa giao (BR-W21): bắt buộc lý do; dòng đã có lệnh sản xuất thì không đổi sản phẩm, không bỏ. */
export function editSo(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof SoEditInput>): SoDto {
  requirePerm(actor, 'order.edit');
  ctx.db.tx(() => {
    const s = requireSo(ctx, id);
    if (s.status === 'cancelled' || s.status === 'delivered') throw conflict('SO_CLOSED', 'Đơn hàng đã đóng');
    if (ctx.db.get('SELECT 1 FROM ws_deliveries WHERE so_id = ?', id)) throw conflict('SO_DELIVERED', 'Đơn đã giao một phần, không sửa được');
    const lines = resolveLines(ctx, actor, i.lines);
    const old = ctx.db.all<Row>('SELECT * FROM ws_so_lines WHERE so_id = ?', id);
    for (const o of old) {
      const keep = lines.find((l) => l.id === o.id);
      const hasWo = ctx.db.get("SELECT 1 FROM ws_work_orders WHERE so_line_id = ? AND status <> 'cancelled'", o.id);
      if (hasWo && (!keep || keep.itemId !== o.item_id)) throw conflict('LINE_HAS_WO', `${o.name} đã có lệnh sản xuất, không bỏ / đổi sản phẩm được`);
    }
    // giữ nguyên giá đã chốt của dòng cũ nếu không đổi giá
    const subtotal = lines.reduce((n, l) => n + l.qty * l.unitPrice, 0);
    if (i.discount !== s.discount) checkDiscount(ctx, actor, i, subtotal);
    for (const o of old) if (!lines.some((l) => l.id === o.id)) ctx.db.run('DELETE FROM ws_so_lines WHERE id = ?', o.id);
    for (const l of lines) {
      if (l.id && old.some((o) => o.id === l.id)) ctx.db.run('UPDATE ws_so_lines SET item_id = ?, name = ?, unit = ?, qty = ?, unit_price = ?, sort = ? WHERE id = ?', l.itemId, l.name, l.unit, l.qty, l.unitPrice, l.sort, l.id);
      else ctx.db.run('INSERT INTO ws_so_lines(id, so_id, item_id, name, unit, qty, unit_price, sort) VALUES (?,?,?,?,?,?,?,?)', uuidv7(), id, l.itemId, l.name, l.unit, l.qty, l.unitPrice, l.sort);
    }
    ctx.db.run(
      'UPDATE ws_sales_orders SET customer_name = ?, customer_phone = ?, address = ?, due_at = ?, discount = ?, discount_reason = ?, note = ?, updated_at = ? WHERE id = ?',
      i.customerName,
      i.customerPhone,
      i.address,
      i.dueAt,
      i.discount,
      i.discountReason,
      i.note,
      ctx.now(),
      id,
    );
    const paid = money(ctx, requireSo(ctx, id));
    if (paid.paid > paid.total) throw conflict('OVERPAID', 'Đã thu nhiều hơn giá trị đơn mới, hãy hoàn tiền trước');
    soEvent(ctx, actor, id, 'edit', i.reason);
    ctx.audit(actor, 'so.edit', 'so', id, { before: old.map((o) => ({ name: o.name, qty: o.qty, price: o.unit_price })), after: lines.map((l) => ({ name: l.name, qty: l.qty, price: l.unitPrice })), discount: i.discount, reason: i.reason });
  });
  ctx.notify('orders');
  return soDto(ctx, requireSo(ctx, id), actor);
}

export function confirmSo(ctx: AppContext, actor: Actor, id: string): SoDto {
  requirePerm(actor, 'order.edit');
  ctx.db.tx(() => {
    const s = requireSo(ctx, id);
    if (s.status !== 'new') return;
    const now = ctx.now();
    ctx.db.run("UPDATE ws_sales_orders SET status = 'confirmed', confirmed_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    soEvent(ctx, actor, id, 'confirm');
  });
  ctx.notify('orders');
  return soDto(ctx, requireSo(ctx, id), actor);
}

/**
 * Lập lệnh từ đơn (BR-W22): mỗi dòng còn thiếu = số đặt − đã giao − tồn kho chưa giữ cho đơn khác − số đang có lệnh.
 * Đơn phải đã xác nhận; sản phẩm chưa có BOM thì bỏ qua và báo.
 */
export function planFromSo(ctx: AppContext, actor: Actor, id: string, clientKey: string): { created: string[]; skipped: string[]; so: SoDto } {
  requirePerm(actor, 'production.plan');
  const created: string[] = [];
  const skipped: string[] = [];
  ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM ws_so_events WHERE detail = ?', `plan:${clientKey}`)) return;
    const s = requireSo(ctx, id);
    if (s.status !== 'confirmed') throw conflict('SO_NOT_CONFIRMED', 'Xác nhận đơn trước khi lập lệnh');
    const day = shopDay(ctx);
    for (const l of ctx.db.all<Row>('SELECT * FROM ws_so_lines WHERE so_id = ? ORDER BY sort', id)) {
      const planned = ctx.db.get<Row>("SELECT COALESCE(SUM(qty - received_qty), 0) AS q FROM ws_work_orders WHERE so_line_id = ? AND status IN ('planned','released','in_progress')", l.id)!.q as number;
      const stock = Math.floor(usableStock(ctx, l.item_id) / 1000);
      const need = l.qty - l.delivered_qty - stock - planned;
      if (need <= 0) continue;
      if (!activeBom(ctx, l.item_id)) {
        skipped.push(l.name);
        continue;
      }
      const wid = insertWoTx(ctx, actor, { itemId: l.item_id, qty: need, planDay: day, dueAt: s.due_at, soId: id, soLineId: l.id });
      created.push(ctx.db.get<Row>('SELECT code FROM ws_work_orders WHERE id = ?', wid)!.code);
    }
    soEvent(ctx, actor, id, 'plan', '', `plan:${clientKey}`);
    if (created.length) ctx.audit(actor, 'wo.create', 'so', id, { from: s.code, orders: created });
  });
  ctx.notify('orders', 'production');
  return { created, skipped, so: soDto(ctx, requireSo(ctx, id), actor) };
}

/** Thu tiền / hoàn tiền (BR-W23): không thu quá giá trị đơn; hoàn cần quyền + lý do, không hoàn quá số đã thu. */
export function paySo(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof SoPaymentInput>): SoDto {
  requirePerm(actor, i.kind === 'refund' ? 'payment.refund' : 'payment.process');
  ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM ws_so_payments WHERE client_key = ?', i.clientKey)) return;
    const s = requireSo(ctx, id);
    const m = money(ctx, s);
    if (i.kind === 'payment') {
      if (s.status === 'cancelled') throw conflict('SO_CANCELLED', 'Đơn đã hủy');
      if (i.amount > m.due) throw conflict('OVERPAY', `Số thu vượt số còn phải thu (${m.due})`);
    } else {
      if (!i.reason.trim()) throw badRequest('Nhập lý do hoàn tiền');
      if (i.amount > m.paid) throw conflict('OVER_REFUND', 'Số hoàn lớn hơn số đã thu');
    }
    ctx.db.run(
      'INSERT INTO ws_so_payments(id, so_id, kind, method, amount, ref, reason, client_key, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      uuidv7(),
      id,
      i.kind,
      i.method,
      i.amount,
      i.ref,
      i.reason,
      i.clientKey,
      actor.userId,
      ctx.now(),
    );
    ctx.audit(actor, i.kind === 'refund' ? 'so.refund' : 'so.payment', 'so', id, { amount: i.amount, method: i.method, reason: i.reason });
  });
  ctx.notify('orders', 'shift');
  return soDto(ctx, requireSo(ctx, id), actor);
}

/**
 * Giao hàng (BR-W24): lấy thành phẩm theo lô (hạn trước, nhập trước), không giao quá số còn phải giao, không giao
 * khi kho không đủ. Phiếu giao ghi lô để truy xuất; giao đủ mọi dòng thì đơn chuyển Đã giao đủ.
 */
export function deliverSo(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof DeliverInput>): { so: SoDto; delivery: DeliveryDto } {
  requirePerm(actor, 'order.deliver');
  let did = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM ws_deliveries WHERE client_key = ?', i.clientKey);
    if (dup) {
      did = dup.id;
      return;
    }
    const s = requireSo(ctx, id);
    if (s.status !== 'confirmed') throw conflict('SO_NOT_CONFIRMED', s.status === 'new' ? 'Xác nhận đơn trước khi giao' : 'Đơn hàng đã đóng');
    const day = shopDay(ctx);
    did = uuidv7();
    const now = ctx.now();
    ctx.db.run(
      'INSERT INTO ws_deliveries(id, code, so_id, client_key, receiver, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)',
      did,
      genCode('PG', day, nextDailySeq(ctx, 'delivery', day)),
      id,
      i.clientKey,
      i.receiver,
      i.note,
      actor.userId,
      now,
    );
    let amount = 0;
    let cogs = 0;
    const out: DeliveryDto['lines'] = [];
    for (const dl of i.lines) {
      const l = ctx.db.get<Row>('SELECT * FROM ws_so_lines WHERE id = ? AND so_id = ?', dl.lineId, id);
      if (!l) throw notFound('Dòng đơn hàng');
      if (dl.qty > l.qty - l.delivered_qty) throw conflict('OVER_DELIVER', `${l.name}: chỉ còn ${l.qty - l.delivered_qty} phải giao`);
      const lots: { code: string; qtyMilli: number }[] = [];
      for (const p of pickLots(ctx, l.item_id, dl.qty * 1000)) {
        cogs += -moveLotTx(ctx, actor, p.lot, -p.qty, { kind: 'deliver', deliveryId: did, reason: s.code });
        lots.push({ code: p.lot.code, qtyMilli: p.qty });
      }
      ctx.db.run('UPDATE ws_so_lines SET delivered_qty = delivered_qty + ? WHERE id = ?', dl.qty, l.id);
      amount += dl.qty * l.unit_price;
      out.push({ name: l.name, unit: l.unit, qty: dl.qty, unitPrice: l.unit_price, lots });
    }
    ctx.db.run('UPDATE ws_deliveries SET amount = ?, cogs = ?, lines_json = ? WHERE id = ?', amount, cogs, JSON.stringify(out), did);
    const left = ctx.db.get<Row>('SELECT COALESCE(SUM(qty - delivered_qty), 0) AS n FROM ws_so_lines WHERE so_id = ?', id)!.n as number;
    if (left === 0) ctx.db.run("UPDATE ws_sales_orders SET status = 'delivered', delivered_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    soEvent(ctx, actor, id, 'deliver', '', out.map((o) => `${o.name} × ${o.qty}`).join(', '));
    ctx.audit(actor, 'so.deliver', 'so', id, { delivery: did, amount, receiver: i.receiver });
  });
  ctx.notify('orders', 'stock', 'shift');
  const d = ctx.db.get<Row>('SELECT * FROM ws_deliveries WHERE id = ?', did)!;
  return { so: soDto(ctx, requireSo(ctx, id), actor), delivery: deliveryDto(ctx, d) };
}

export function getDelivery(ctx: AppContext, actor: Actor, id: string): DeliveryDto {
  requirePerm(actor, 'order.view');
  const d = ctx.db.get<Row>('SELECT * FROM ws_deliveries WHERE id = ?', id);
  if (!d) throw notFound('Phiếu giao hàng');
  const dto = deliveryDto(ctx, d);
  return roleCan(actor.role, 'cost.view') ? dto : { ...dto, cogs: 0 };
}

/** Hủy đơn (BR-W25): chưa giao; đã thu thì hoàn trước; lệnh còn kế hoạch của đơn bị hủy theo, lệnh đang làm giữ lại thành hàng tồn. */
export function cancelSo(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof SoCancelInput>): SoDto {
  requirePerm(actor, 'order.cancel');
  ctx.db.tx(() => {
    const s = requireSo(ctx, id);
    if (s.status === 'cancelled') return;
    if (s.status === 'delivered' || ctx.db.get('SELECT 1 FROM ws_deliveries WHERE so_id = ?', id)) throw conflict('SO_DELIVERED', 'Đơn đã giao, không hủy được');
    if (money(ctx, s).paid > 0) throw conflict('SO_PAID', 'Đơn đã thu tiền, hãy hoàn tiền trước khi hủy');
    for (const w of ctx.db.all<Row>("SELECT * FROM ws_work_orders WHERE so_id = ? AND status = 'planned'", id)) cancelWoTx(ctx, actor, w, `Hủy theo đơn ${s.code}: ${i.reason}`);
    const now = ctx.now();
    ctx.db.run("UPDATE ws_sales_orders SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, updated_at = ? WHERE id = ?", now, i.reason, now, id);
    soEvent(ctx, actor, id, 'cancel', i.reason);
    ctx.audit(actor, 'so.cancel', 'so', id, { code: s.code, reason: i.reason });
  });
  ctx.notify('orders', 'production');
  return soDto(ctx, requireSo(ctx, id), actor);
}
