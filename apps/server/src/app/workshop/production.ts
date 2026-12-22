// SPDX-License-Identifier: GPL-3.0-or-later
// LỆNH SẢN XUẤT (docs/02-dac-ta.md A5) — lõi dùng lại cho HOLO Construction / HOLO Farm:
//   lập lệnh (chốt BOM: vật tư cần + tuyến công đoạn + giá định mức) → phát lệnh (kiểm vật tư) → cấp vật tư theo lô
//   → ghi sản lượng từng công đoạn (đạt / lỗi / làm lại, giờ máy, giờ công) → nhập kho thành phẩm → quyết toán
//   (chi phí thực tế so định mức). Hủy cần lý do.
// Số lượng chảy qua tuyến: đầu vào công đoạn đầu = số lệnh; đầu vào công đoạn sau = số đạt của công đoạn trước.
// Làm lại không làm mất hàng: số làm lại vẫn nằm chờ ở công đoạn đó (chỉ tính số lần và chi phí giờ).
import type { z } from 'zod';
import type { CloseWoInput, CreateWoInput, IssueInput, OpReportInput, PlanDto, ReceiveInput, ReleaseWoInput, ReturnInput, WoCostDto, WoDetailDto, WoDto, WoEditInput, WoMaterialDto, WoOpDto, WoQuery, WoRowDto } from '@workshop/shared';
import { roleCan } from '@workshop/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Param, Row } from '../../db/database.ts';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.ts';
import { uuidv7 } from '../../core/ids.ts';
import { requirePerm } from '../perm.ts';
import { shopDay } from '../shop.ts';
import { genCode, nextDailySeq, userName } from '../common.ts';
import { activeBom, bomDto, componentStdCost } from './bom.ts';
import { insertLotTx, insertMoveTx, moveLotTx, pickLots, requireItem, usableStock } from './stock.ts';
import { stageCapacity } from './catalog.ts';

const OPEN = ['planned', 'released', 'in_progress'];

export function requireWo(ctx: AppContext, id: string): Row {
  const w = ctx.db.get<Row>('SELECT * FROM ws_work_orders WHERE id = ?', id);
  if (!w) throw notFound('Lệnh sản xuất');
  return w;
}

function seenKey(ctx: AppContext, key: string): boolean {
  return !!ctx.db.get('SELECT 1 FROM ws_wo_events WHERE client_key = ?', key);
}

function woEvent(ctx: AppContext, actor: Actor, woId: string, e: { kind: string; detail?: string; amount?: number; reason?: string; clientKey?: string | null }): void {
  ctx.db.run(
    'INSERT INTO ws_wo_events(id, wo_id, kind, detail, amount, reason, client_key, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    uuidv7(),
    woId,
    e.kind,
    e.detail ?? '',
    e.amount ?? 0,
    e.reason ?? '',
    e.clientKey ?? null,
    actor.userId,
    ctx.now(),
  );
}

// ---------------------------------------------------------------- tính toán trên lệnh

/** Công đoạn của lệnh với số lượng chảy qua tuyến. */
export function woOps(ctx: AppContext, w: Row): WoOpDto[] {
  const ops = ctx.db.all<Row>('SELECT * FROM ws_wo_ops WHERE wo_id = ? ORDER BY seq', w.id);
  const sums = new Map<string, Row>();
  for (const r of ctx.db.all<Row>(
    'SELECT op_id, SUM(good_qty) AS g, SUM(scrap_qty) AS s, SUM(rework_qty) AS rw, SUM(machine_min) AS mm, SUM(labor_min) AS lm, SUM(labor_cost) AS lc, SUM(machine_cost) AS mc FROM ws_op_reports WHERE wo_id = ? GROUP BY op_id',
    w.id,
  ))
    sums.set(r.op_id, r);
  let input = w.qty as number;
  let prevDone = true;
  return ops.map((o) => {
    const s = sums.get(o.id);
    const good = s?.g ?? 0;
    const scrap = s?.s ?? 0;
    const waiting = Math.max(0, input - good - scrap);
    const done = prevDone && waiting === 0;
    const dto: WoOpDto = {
      id: o.id,
      seq: o.seq,
      stageId: o.stage_id,
      stageName: o.stage_name,
      isQc: !!o.is_qc,
      stdSec: o.std_sec,
      inputQty: input,
      goodQty: good,
      scrapQty: scrap,
      reworkQty: s?.rw ?? 0,
      waitingQty: waiting,
      machineMin: s?.mm ?? 0,
      laborMin: s?.lm ?? 0,
      laborCost: s?.lc ?? 0,
      machineCost: s?.mc ?? 0,
      done,
    };
    input = good;
    prevDone = done;
    return dto;
  });
}

/** Vật tư của lệnh: cần theo định mức, đã cấp (trừ phần trả), giá trị thực, lô đang ở lệnh. */
export function woMaterials(ctx: AppContext, w: Row): WoMaterialDto[] {
  return ctx.db.all<Row>('SELECT m.*, i.code, i.name, i.kind, i.unit FROM ws_wo_materials m JOIN ws_items i ON i.id = m.item_id WHERE m.wo_id = ? ORDER BY i.kind DESC, i.code', w.id).map((m) => {
    const lots = ctx.db
      .all<Row>("SELECT l.id, l.code, -SUM(mv.qty_milli) AS q, -SUM(mv.amount) AS a FROM ws_moves mv JOIN ws_lots l ON l.id = mv.lot_id WHERE mv.wo_id = ? AND mv.item_id = ? AND mv.kind IN ('issue','return') GROUP BY l.id ORDER BY l.code", w.id, m.item_id);
    return {
      itemId: m.item_id,
      code: m.code,
      name: m.name,
      kind: m.kind,
      unit: m.unit,
      perUnitMilli: m.per_unit_milli,
      requiredMilli: m.per_unit_milli * w.qty,
      issuedMilli: lots.reduce((n, l) => n + l.q, 0),
      stockMilli: usableStock(ctx, m.item_id),
      stdUnitCost: m.std_unit_cost,
      actualAmount: lots.reduce((n, l) => n + l.a, 0),
      lots: lots.filter((l) => l.q > 0).map((l) => ({ lotId: l.id, lotCode: l.code, qtyMilli: l.q })),
    };
  });
}

/** Chi phí định mức / thực tế của lệnh (BR-W17). */
export function woCost(w: Row, mats: WoMaterialDto[], ops: WoOpDto[]): WoCostDto {
  const basis = w.received_qty > 0 ? w.received_qty : w.status === 'closed' ? 0 : w.qty;
  const unitStd = w.unit_material_std + w.unit_labor_std + w.unit_machine_std;
  const materialActual = mats.reduce((n, m) => n + m.actualAmount, 0);
  const laborActual = ops.reduce((n, o) => n + o.laborCost, 0);
  const machineActual = ops.reduce((n, o) => n + o.machineCost, 0);
  const actual = materialActual + laborActual + machineActual;
  const std = unitStd * basis;
  return {
    materialStd: w.unit_material_std * basis,
    laborStd: w.unit_labor_std * basis,
    machineStd: w.unit_machine_std * basis,
    std,
    materialActual,
    laborActual,
    machineActual,
    actual,
    unitStd,
    unitActual: w.received_qty > 0 ? Math.round(actual / w.received_qty) : 0,
    variance: actual - std,
    wipValue: OPEN.includes(w.status) ? Math.max(0, actual - unitStd * w.received_qty) : 0,
  };
}

const isLate = (w: Row, now: number) => !!w.due_at && ((OPEN.includes(w.status) && now > w.due_at) || (w.status === 'closed' && w.closed_at > w.due_at));

export function woDto(ctx: AppContext, w: Row): WoDto {
  const item = requireItem(ctx, w.item_id);
  const bom = ctx.db.get<Row>('SELECT version FROM ws_boms WHERE id = ?', w.bom_id);
  const so = w.so_id ? ctx.db.get<Row>('SELECT code, customer_name FROM ws_sales_orders WHERE id = ?', w.so_id) : null;
  const ops = woOps(ctx, w);
  const mats = woMaterials(ctx, w);
  const last = ops[ops.length - 1];
  const goodQty = last?.goodQty ?? 0;
  return {
    id: w.id,
    code: w.code,
    itemId: w.item_id,
    itemCode: item.code,
    itemName: item.name,
    itemKind: item.kind,
    unit: item.unit,
    bomId: w.bom_id,
    bomVersion: bom?.version ?? 0,
    qty: w.qty,
    status: w.status,
    planDay: w.plan_day,
    dueAt: w.due_at ?? null,
    late: isLate(w, ctx.now()),
    soId: w.so_id ?? null,
    soCode: so?.code ?? '',
    customerName: so?.customer_name ?? '',
    soLineId: w.so_line_id ?? null,
    note: w.note,
    receivedQty: w.received_qty,
    goodQty,
    scrapQty: ops.reduce((n, o) => n + o.scrapQty, 0),
    reworkQty: ops.reduce((n, o) => n + o.reworkQty, 0),
    wipQty: OPEN.includes(w.status) ? ops.reduce((n, o) => n + o.waitingQty, 0) + Math.max(0, goodQty - w.received_qty) : 0,
    progress: w.qty > 0 ? Math.min(100, Math.round((w.received_qty * 100) / w.qty)) : 0,
    materials: mats,
    ops,
    cost: woCost(w, mats, ops),
    lots: ctx.db.all<Row>('SELECT id, code, qty_in_milli FROM ws_lots WHERE wo_id = ? ORDER BY received_at', w.id).map((l) => ({ id: l.id, code: l.code, qtyMilli: l.qty_in_milli })),
    releasedAt: w.released_at ?? null,
    startedAt: w.started_at ?? null,
    closedAt: w.closed_at ?? null,
    cancelReason: w.cancel_reason,
    closeNote: w.close_note,
    createdBy: userName(ctx, w.created_by),
    createdAt: w.created_at,
  };
}

export function woRow(ctx: AppContext, w: Row): WoRowDto {
  const item = ctx.db.get<Row>('SELECT name, unit FROM ws_items WHERE id = ?', w.item_id)!;
  const so = w.so_id ? ctx.db.get<Row>('SELECT code, customer_name FROM ws_sales_orders WHERE id = ?', w.so_id) : null;
  const ops = woOps(ctx, w);
  const cur = OPEN.includes(w.status) ? ops.find((o) => o.waitingQty > 0) : undefined;
  return {
    id: w.id,
    code: w.code,
    itemName: item.name,
    unit: item.unit,
    qty: w.qty,
    receivedQty: w.received_qty,
    scrapQty: ops.reduce((n, o) => n + o.scrapQty, 0),
    status: w.status,
    planDay: w.plan_day,
    dueAt: w.due_at ?? null,
    late: isLate(w, ctx.now()),
    soCode: so?.code ?? '',
    customerName: so?.customer_name ?? '',
    currentStage: cur?.stageName ?? '',
    progress: w.qty > 0 ? Math.min(100, Math.round((w.received_qty * 100) / w.qty)) : 0,
  };
}

// ---------------------------------------------------------------- lập / sửa lệnh

/** Lập lệnh trong transaction: chốt BOM đang áp dụng vào lệnh (BR-W09). */
export function insertWoTx(ctx: AppContext, actor: Actor, i: { itemId: string; qty: number; planDay: string; dueAt: number | null; soId?: string | null; soLineId?: string | null; note?: string; clientKey?: string | null }): string {
  const item = requireItem(ctx, i.itemId);
  if (item.kind === 'material') throw badRequest('Vật tư mua về không lập lệnh sản xuất');
  const bomRow = activeBom(ctx, i.itemId);
  if (!bomRow) throw conflict('NO_BOM', `${item.name} chưa có định mức đang áp dụng`);
  const bom = bomDto(ctx, bomRow);
  const id = uuidv7();
  const day = shopDay(ctx);
  const now = ctx.now();
  ctx.db.run(
    `INSERT INTO ws_work_orders(id, code, client_key, item_id, bom_id, qty, status, plan_day, due_at, so_id, so_line_id, unit_material_std, unit_labor_std, unit_machine_std, note, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,'planned',?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    genCode('LS', day, nextDailySeq(ctx, 'wo', day)),
    i.clientKey ?? null,
    i.itemId,
    bomRow.id,
    i.qty,
    i.planDay,
    i.dueAt,
    i.soId ?? null,
    i.soLineId ?? null,
    bom.materialStd,
    bom.laborStd,
    bom.machineStd,
    i.note ?? '',
    actor.userId,
    now,
    now,
  );
  for (const l of bom.lines) ctx.db.run('INSERT INTO ws_wo_materials(wo_id, item_id, per_unit_milli, std_unit_cost) VALUES (?,?,?,?)', id, l.componentId, l.qtyMilli, componentStdCost(ctx, l.componentId));
  for (const o of bom.ops) ctx.db.run('INSERT INTO ws_wo_ops(id, wo_id, seq, stage_id, stage_name, is_qc, std_sec) VALUES (?,?,?,?,?,?,?)', uuidv7(), id, o.seq, o.stageId, o.stageName, o.isQc ? 1 : 0, o.stdSec);
  woEvent(ctx, actor, id, { kind: 'create', detail: `${item.name} × ${i.qty} · BOM v${bom.version}` });
  return id;
}

export function createWo(ctx: AppContext, actor: Actor, i: z.infer<typeof CreateWoInput>): WoDto {
  requirePerm(actor, 'production.plan');
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM ws_work_orders WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    let soId: string | null = null;
    if (i.soLineId) {
      const line = ctx.db.get<Row>('SELECT l.*, s.status FROM ws_so_lines l JOIN ws_sales_orders s ON s.id = l.so_id WHERE l.id = ?', i.soLineId);
      if (!line) throw notFound('Dòng đơn hàng');
      if (line.status === 'cancelled' || line.status === 'delivered') throw conflict('SO_CLOSED', 'Đơn hàng đã đóng');
      if (line.item_id !== i.itemId) throw badRequest('Sản phẩm không khớp dòng đơn hàng');
      soId = line.so_id;
    }
    id = insertWoTx(ctx, actor, { itemId: i.itemId, qty: i.qty, planDay: i.planDay, dueAt: i.dueAt, soId, soLineId: i.soLineId, note: i.note, clientKey: i.clientKey });
    ctx.audit(actor, 'wo.create', 'wo', id, { item: i.itemId, qty: i.qty, day: i.planDay });
  });
  ctx.notify('production', 'orders');
  return woDto(ctx, requireWo(ctx, id));
}

/** Sửa số lượng / ngày khi lệnh còn là kế hoạch; bắt buộc lý do. */
export function editWo(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof WoEditInput>): WoDto {
  requirePerm(actor, 'production.plan');
  ctx.db.tx(() => {
    const w = requireWo(ctx, id);
    if (w.status !== 'planned') throw conflict('WO_RELEASED', 'Lệnh đã phát, không sửa số lượng được');
    ctx.db.run('UPDATE ws_work_orders SET qty = ?, plan_day = ?, due_at = ?, note = ?, updated_at = ? WHERE id = ?', i.qty, i.planDay, i.dueAt, i.note, ctx.now(), id);
    woEvent(ctx, actor, id, { kind: 'edit', detail: `${w.qty} → ${i.qty}`, reason: i.reason });
    ctx.audit(actor, 'wo.edit', 'wo', id, { before: { qty: w.qty, planDay: w.plan_day }, after: { qty: i.qty, planDay: i.planDay }, reason: i.reason });
  });
  ctx.notify('production');
  return woDto(ctx, requireWo(ctx, id));
}

export function listWos(ctx: AppContext, actor: Actor, q: z.infer<typeof WoQuery>): WoRowDto[] {
  requirePerm(actor, 'production.view');
  const where: string[] = [];
  const args: Param[] = [];
  if (q.status === 'open') where.push(`w.status IN ('planned','released','in_progress')`);
  else if (q.status !== 'all') {
    where.push('w.status = ?');
    args.push(q.status);
  }
  if (q.from) {
    where.push('w.plan_day >= ?');
    args.push(q.from);
  }
  if (q.to) {
    where.push('w.plan_day <= ?');
    args.push(q.to);
  }
  if (q.soId) {
    where.push('w.so_id = ?');
    args.push(q.soId);
  }
  if (q.q) {
    where.push('(w.code LIKE ? OR i.name LIKE ? OR i.code LIKE ? OR s.code LIKE ? OR s.customer_name LIKE ?)');
    args.push(...Array<string>(5).fill(`%${q.q}%`));
  }
  const rows = ctx.db.all<Row>(
    `SELECT w.* FROM ws_work_orders w JOIN ws_items i ON i.id = w.item_id LEFT JOIN ws_sales_orders s ON s.id = w.so_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY CASE WHEN w.status IN ('planned','released','in_progress') THEN 0 ELSE 1 END, COALESCE(w.due_at, 9e15), w.plan_day, w.code LIMIT ?`,
    ...args,
    q.limit,
  );
  return rows.map((w) => woRow(ctx, w));
}

export function getWo(ctx: AppContext, actor: Actor, id: string): WoDetailDto {
  requirePerm(actor, 'production.view');
  const w = requireWo(ctx, id);
  const wo = woDto(ctx, w);
  if (!roleCan(actor.role, 'cost.view')) {
    // không có quyền xem giá thành: ẩn tiền
    wo.cost = { materialStd: 0, laborStd: 0, machineStd: 0, std: 0, materialActual: 0, laborActual: 0, machineActual: 0, actual: 0, unitStd: 0, unitActual: 0, variance: 0, wipValue: 0 };
    wo.materials = wo.materials.map((m) => ({ ...m, stdUnitCost: 0, actualAmount: 0 }));
    wo.ops = wo.ops.map((o) => ({ ...o, laborCost: 0, machineCost: 0 }));
  }
  const showCost = roleCan(actor.role, 'cost.view');
  const reports = ctx.db
    .all<Row>('SELECT r.*, o.stage_name, m.name AS machine_name FROM ws_op_reports r JOIN ws_wo_ops o ON o.id = r.op_id LEFT JOIN ws_machines m ON m.id = r.machine_id WHERE r.wo_id = ? ORDER BY r.created_at', id)
    .map((r) => ({
      id: r.id,
      opId: r.op_id,
      stageName: r.stage_name,
      machineName: r.machine_name ?? '',
      goodQty: r.good_qty,
      scrapQty: r.scrap_qty,
      reworkQty: r.rework_qty,
      machineMin: r.machine_min,
      laborMin: r.labor_min,
      laborCost: showCost ? r.labor_cost : 0,
      machineCost: showCost ? r.machine_cost : 0,
      reason: r.reason,
      note: r.note,
      user: userName(ctx, r.user_id),
      createdAt: r.created_at,
    }));
  const events = ctx.db
    .all<Row>('SELECT * FROM ws_wo_events WHERE wo_id = ? ORDER BY created_at', id)
    .map((e) => ({ kind: e.kind, detail: e.detail, amount: showCost ? e.amount : 0, reason: e.reason, user: userName(ctx, e.user_id), createdAt: e.created_at }));
  return { wo, reports, events };
}

// ---------------------------------------------------------------- phát lệnh, cấp / trả vật tư

/** Vật tư còn thiếu để cấp đủ cho lệnh, so với tồn dùng được. */
function shortages(ctx: AppContext, w: Row): { itemId: string; name: string; needMilli: number; stockMilli: number }[] {
  return woMaterials(ctx, w)
    .map((m) => ({ itemId: m.itemId, name: m.name, needMilli: Math.max(0, m.requiredMilli - m.issuedMilli), stockMilli: m.stockMilli }))
    .filter((m) => m.needMilli > m.stockMilli);
}

/** Phát lệnh (BR-W10): thiếu vật tư thì chặn; có quyền stock.override và lý do thì vẫn phát. */
export function releaseWo(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof ReleaseWoInput>): WoDto {
  requirePerm(actor, 'production.plan');
  ctx.db.tx(() => {
    if (seenKey(ctx, i.clientKey)) return;
    const w = requireWo(ctx, id);
    if (w.status !== 'planned') throw conflict('WO_NOT_PLANNED', 'Lệnh không ở trạng thái kế hoạch');
    const short = shortages(ctx, w);
    if (short.length) {
      if (!i.override) throw conflict('SHORTAGE', `Thiếu vật tư: ${short.map((s) => s.name).join(', ')}`, short);
      if (!roleCan(actor.role, 'stock.override')) throw forbidden('Cần quyền phát lệnh khi thiếu vật tư');
      if (!i.reason.trim()) throw badRequest('Nhập lý do phát lệnh khi thiếu vật tư');
      ctx.audit(actor, 'wo.release_short', 'wo', id, { reason: i.reason, short });
    }
    const now = ctx.now();
    ctx.db.run("UPDATE ws_work_orders SET status = 'released', released_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    woEvent(ctx, actor, id, { kind: 'release', reason: i.reason, clientKey: i.clientKey });
  });
  ctx.notify('production');
  return woDto(ctx, requireWo(ctx, id));
}

function assertRunning(w: Row): void {
  if (w.status === 'planned') throw conflict('WO_NOT_RELEASED', 'Lệnh chưa phát');
  if (w.status === 'closed') throw conflict('WO_CLOSED', 'Lệnh đã quyết toán');
  if (w.status === 'cancelled') throw conflict('WO_CANCELLED', 'Lệnh đã hủy');
}

/** Cấp vật tư theo lô (BR-W11). Không ghi dòng = cấp nốt phần còn thiếu theo định mức. Cấp vượt định mức cần lý do. */
export function issueMaterials(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof IssueInput>): WoDto {
  requirePerm(actor, 'stock.issue');
  ctx.db.tx(() => {
    if (seenKey(ctx, i.clientKey)) return;
    const w = requireWo(ctx, id);
    assertRunning(w);
    const mats = woMaterials(ctx, w);
    const lines = i.lines.length
      ? i.lines
      : mats.filter((m) => m.requiredMilli > m.issuedMilli).map((m) => ({ itemId: m.itemId, qtyMilli: m.requiredMilli - m.issuedMilli, lotId: null as string | null }));
    if (!lines.length) throw conflict('NOTHING_TO_ISSUE', 'Lệnh đã nhận đủ vật tư theo định mức');
    const over: string[] = [];
    let total = 0;
    const issued = new Map<string, number>();
    for (const l of lines) {
      const m = mats.find((x) => x.itemId === l.itemId);
      if (!m) throw badRequest('Vật tư không có trong định mức của lệnh');
      const after = m.issuedMilli + (issued.get(l.itemId) ?? 0) + l.qtyMilli;
      issued.set(l.itemId, (issued.get(l.itemId) ?? 0) + l.qtyMilli);
      if (after > m.requiredMilli) over.push(m.name);
      for (const p of pickLots(ctx, l.itemId, l.qtyMilli, l.lotId)) total += -moveLotTx(ctx, actor, p.lot, -p.qty, { kind: 'issue', woId: id, reason: w.code });
    }
    if (over.length) {
      if (!i.reason.trim()) throw badRequest(`Cấp vượt định mức: ${over.join(', ')}. Nhập lý do`);
      ctx.audit(actor, 'wo.over_issue', 'wo', id, { items: over, reason: i.reason });
    }
    woEvent(ctx, actor, id, { kind: 'issue', detail: lines.map((l) => `${mats.find((m) => m.itemId === l.itemId)?.name} ${l.qtyMilli / 1000}`).join(', '), amount: total, reason: i.reason, clientKey: i.clientKey });
  });
  ctx.notify('production', 'stock');
  return woDto(ctx, requireWo(ctx, id));
}

/** Trả vật tư thừa về đúng lô đã cấp (BR-W12). */
export function returnMaterials(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof ReturnInput>): WoDto {
  requirePerm(actor, 'stock.issue');
  ctx.db.tx(() => {
    if (seenKey(ctx, i.clientKey)) return;
    const w = requireWo(ctx, id);
    if (w.status === 'closed') throw conflict('WO_CLOSED', 'Lệnh đã quyết toán');
    if (w.status === 'planned') throw conflict('WO_NOT_RELEASED', 'Lệnh chưa phát');
    let total = 0;
    for (const l of i.lines) {
      const lot = ctx.db.get<Row>('SELECT * FROM ws_lots WHERE id = ?', l.lotId);
      if (!lot) throw notFound('Lô');
      const net = -(ctx.db.get<Row>("SELECT COALESCE(SUM(qty_milli), 0) AS s FROM ws_moves WHERE wo_id = ? AND lot_id = ? AND kind IN ('issue','return')", id, l.lotId)!.s as number);
      if (l.qtyMilli > net) throw conflict('RETURN_TOO_MUCH', `Lô ${lot.code} chỉ cấp cho lệnh ${net / 1000}`);
      total += moveLotTx(ctx, actor, lot, l.qtyMilli, { kind: 'return', woId: id, reason: i.reason || w.code });
    }
    woEvent(ctx, actor, id, { kind: 'return', amount: total, reason: i.reason, clientKey: i.clientKey });
  });
  ctx.notify('production', 'stock');
  return woDto(ctx, requireWo(ctx, id));
}

// ---------------------------------------------------------------- sản lượng công đoạn

/**
 * Ghi sản lượng ở một công đoạn (BR-W13, BR-W14): đạt + lỗi không vượt số đang chờ ở công đoạn; có lỗi / làm lại thì
 * bắt buộc lý do; công đoạn kiểm tra chất lượng cần quyền qc.check. Giờ công × đơn giá công đoạn, giờ máy × đơn giá máy.
 */
export function reportOp(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof OpReportInput>): WoDto {
  requirePerm(actor, 'production.report');
  ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM ws_op_reports WHERE client_key = ?', i.clientKey)) return;
    const w = requireWo(ctx, id);
    assertRunning(w);
    const op = ctx.db.get<Row>('SELECT * FROM ws_wo_ops WHERE id = ? AND wo_id = ?', i.opId, id);
    if (!op) throw notFound('Công đoạn của lệnh');
    if (op.is_qc && !roleCan(actor.role, 'qc.check')) throw forbidden('Công đoạn kiểm tra chất lượng cần quyền kiểm tra');
    if (i.goodQty + i.scrapQty + i.reworkQty + i.machineMin + i.laborMin === 0) throw badRequest('Nhập số lượng hoặc thời gian');
    const cur = woOps(ctx, w).find((o) => o.id === op.id)!;
    if (i.goodQty + i.scrapQty > cur.waitingQty) throw conflict('OVER_INPUT', `Công đoạn ${op.stage_name} chỉ còn ${cur.waitingQty} chờ xử lý`);
    if ((i.scrapQty > 0 || i.reworkQty > 0) && !i.reason.trim()) throw badRequest(op.is_qc ? 'Nhập lý do không đạt' : 'Nhập lý do lỗi / làm lại');
    const stage = ctx.db.get<Row>('SELECT * FROM ws_stages WHERE id = ?', op.stage_id)!;
    let machineRate = 0;
    if (i.machineId) {
      const m = ctx.db.get<Row>('SELECT * FROM ws_machines WHERE id = ?', i.machineId);
      if (!m || m.stage_id !== op.stage_id) throw badRequest('Máy không thuộc công đoạn này');
      if (m.status !== 'active') throw conflict('MACHINE_DOWN', `Máy ${m.name} đang ${m.status === 'maintenance' ? 'bảo trì' : 'ngừng dùng'}`);
      machineRate = m.rate_per_hour;
    } else if (i.machineMin > 0) {
      machineRate = stageCapacity(ctx, stage.id, stage.manual_capacity_min).machineRate;
    }
    const laborCost = Math.round((i.laborMin * stage.labor_rate) / 60);
    const machineCost = Math.round((i.machineMin * machineRate) / 60);
    const now = ctx.now();
    ctx.db.run(
      'INSERT INTO ws_op_reports(id, wo_id, op_id, machine_id, good_qty, scrap_qty, rework_qty, machine_min, labor_min, labor_cost, machine_cost, reason, note, client_key, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      uuidv7(),
      id,
      op.id,
      i.machineId,
      i.goodQty,
      i.scrapQty,
      i.reworkQty,
      i.machineMin,
      i.laborMin,
      laborCost,
      machineCost,
      i.reason,
      i.note,
      i.clientKey,
      actor.userId,
      now,
    );
    if (w.status === 'released') ctx.db.run("UPDATE ws_work_orders SET status = 'in_progress', started_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    else ctx.db.run('UPDATE ws_work_orders SET updated_at = ? WHERE id = ?', now, id);
    if (i.scrapQty > 0 || i.reworkQty > 0) ctx.audit(actor, op.is_qc ? 'qc.fail' : 'wo.scrap', 'wo', id, { stage: op.stage_name, scrap: i.scrapQty, rework: i.reworkQty, reason: i.reason });
  });
  ctx.notify('production');
  return woDto(ctx, requireWo(ctx, id));
}

// ---------------------------------------------------------------- nhập kho, quyết toán, hủy

/** Nhập kho thành phẩm từ số đạt của công đoạn cuối (BR-W15): sinh lô, giá tạm theo định mức. */
export function receiveOutput(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof ReceiveInput>): WoDto {
  requirePerm(actor, 'stock.issue');
  ctx.db.tx(() => {
    if (seenKey(ctx, i.clientKey)) return;
    const w = requireWo(ctx, id);
    assertRunning(w);
    const ops = woOps(ctx, w);
    const ready = (ops[ops.length - 1]?.goodQty ?? 0) - w.received_qty;
    if (i.qty > ready) throw conflict('NOT_READY', `Chỉ có ${Math.max(0, ready)} sản phẩm đạt ở công đoạn cuối chờ nhập kho`);
    const hasMats = !!ctx.db.get('SELECT 1 FROM ws_wo_materials WHERE wo_id = ?', id);
    if (hasMats && !ctx.db.get("SELECT 1 FROM ws_moves WHERE wo_id = ? AND kind = 'issue'", id)) throw conflict('NOT_ISSUED', 'Lệnh chưa được cấp vật tư');
    const unitStd = w.unit_material_std + w.unit_labor_std + w.unit_machine_std;
    const lotId = insertLotTx(ctx, actor, { itemId: w.item_id, qtyMilli: i.qty * 1000, unitCost: unitStd, source: 'output', woId: id, note: w.code });
    insertMoveTx(ctx, actor, { itemId: w.item_id, lotId, kind: 'output', qtyMilli: i.qty * 1000, unitCost: unitStd, woId: id, reason: w.code });
    ctx.db.run('UPDATE ws_work_orders SET received_qty = received_qty + ?, updated_at = ? WHERE id = ?', i.qty, ctx.now(), id);
    woEvent(ctx, actor, id, { kind: 'receive', detail: String(i.qty), amount: unitStd * i.qty, clientKey: i.clientKey });
  });
  ctx.notify('production', 'stock', 'orders');
  return woDto(ctx, requireWo(ctx, id));
}

/**
 * Quyết toán (BR-W16, BR-W17): chốt chi phí thực tế (vật tư theo giá lô đã cấp − trả, giờ công, giờ máy), giá thành
 * thực tế / sản phẩm = thực tế / số đã nhập kho; cập nhật giá lô thành phẩm của lệnh. Nhập thiếu so với lệnh hoặc
 * còn dở dang thì bắt buộc lý do. Sau quyết toán lệnh khóa.
 */
export function closeWo(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof CloseWoInput>): WoDto {
  requirePerm(actor, 'production.plan');
  ctx.db.tx(() => {
    if (seenKey(ctx, i.clientKey)) return;
    const w = requireWo(ctx, id);
    assertRunning(w);
    const dto = woDto(ctx, w);
    if ((w.received_qty < w.qty || dto.wipQty > 0) && !i.reason.trim()) throw badRequest(`Mới nhập kho ${w.received_qty}/${w.qty}, còn dở dang ${dto.wipQty}. Nhập lý do quyết toán`);
    const now = ctx.now();
    const cost = woCost({ ...w, status: 'closed' }, dto.materials, dto.ops);
    const unitActual = w.received_qty > 0 ? Math.round(cost.actual / w.received_qty) : null;
    if (unitActual !== null) ctx.db.run('UPDATE ws_lots SET unit_cost = ? WHERE wo_id = ?', unitActual, id);
    ctx.db.run("UPDATE ws_work_orders SET status = 'closed', actual_unit_cost = ?, close_note = ?, closed_at = ?, updated_at = ? WHERE id = ?", unitActual, i.reason, now, now, id);
    woEvent(ctx, actor, id, { kind: 'close', detail: `${w.received_qty}/${w.qty}`, amount: cost.actual, reason: i.reason, clientKey: i.clientKey });
    ctx.audit(actor, 'wo.close', 'wo', id, { received: w.received_qty, qty: w.qty, std: cost.std, actual: cost.actual, variance: cost.variance, reason: i.reason });
  });
  ctx.notify('production', 'stock');
  return woDto(ctx, requireWo(ctx, id));
}

/** Hủy lệnh (BR-W18): cần lý do; lệnh đã nhập kho thì phải quyết toán. Vật tư đã cấp không trả là hao hụt. */
export function cancelWo(ctx: AppContext, actor: Actor, id: string, reason: string): WoDto {
  requirePerm(actor, 'production.plan');
  ctx.db.tx(() => {
    const w = requireWo(ctx, id);
    if (!OPEN.includes(w.status)) throw conflict('WO_DONE', 'Lệnh đã đóng');
    if (w.received_qty > 0) throw conflict('WO_RECEIVED', 'Lệnh đã nhập kho thành phẩm, hãy quyết toán thay vì hủy');
    cancelWoTx(ctx, actor, w, reason);
  });
  ctx.notify('production', 'orders');
  return woDto(ctx, requireWo(ctx, id));
}

export function cancelWoTx(ctx: AppContext, actor: Actor, w: Row, reason: string): void {
  const now = ctx.now();
  const issued = woMaterials(ctx, w).reduce((n, m) => n + m.actualAmount, 0);
  ctx.db.run("UPDATE ws_work_orders SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, updated_at = ? WHERE id = ?", now, reason, now, w.id);
  woEvent(ctx, actor, w.id, { kind: 'cancel', amount: issued, reason });
  ctx.audit(actor, 'wo.cancel', 'wo', w.id, { code: w.code, status: w.status, issuedValue: issued, reason });
}

// ---------------------------------------------------------------- kế hoạch: vật tư & năng lực

/** Kế hoạch (BR-W19): vật tư còn cần cho các lệnh đang mở so với tồn; tải công đoạn so với năng lực / ngày. */
export function plan(ctx: AppContext, actor: Actor): PlanDto {
  requirePerm(actor, 'production.view');
  const wos = ctx.db.all<Row>("SELECT * FROM ws_work_orders WHERE status IN ('planned','released','in_progress') ORDER BY COALESCE(due_at, 9e15), plan_day");
  const need = new Map<string, PlanDto['materials'][number]>();
  const load = new Map<string, number>();
  for (const w of wos) {
    for (const m of woMaterials(ctx, w)) {
      const rest = Math.max(0, m.requiredMilli - m.issuedMilli);
      if (!rest) continue;
      const n = need.get(m.itemId) ?? { itemId: m.itemId, code: m.code, name: m.name, kind: m.kind, unit: m.unit, needMilli: 0, stockMilli: m.stockMilli, shortMilli: 0, orders: [] };
      n.needMilli += rest;
      n.orders.push(w.code);
      need.set(m.itemId, n);
    }
    for (const o of woOps(ctx, w)) {
      const remaining = Math.max(0, w.qty - o.goodQty - o.scrapQty);
      load.set(o.stageId, (load.get(o.stageId) ?? 0) + (remaining * o.stdSec) / 60);
    }
  }
  const stages = ctx.db.all<Row>('SELECT * FROM ws_stages WHERE active = 1 ORDER BY sort, name').map((s) => {
    const cap = stageCapacity(ctx, s.id, s.manual_capacity_min).capacityMinPerDay;
    const l = Math.round(load.get(s.id) ?? 0);
    return { stageId: s.id, name: s.name, loadMin: l, capacityMinPerDay: cap, days: cap > 0 ? Math.round((l / cap) * 10) / 10 : null };
  });
  // Dòng đơn hàng còn phải giao mà sản phẩm chưa có BOM đang áp dụng
  const missing = ctx.db.all<Row>(
    `SELECT DISTINCT i.id, i.name, s.code FROM ws_so_lines l JOIN ws_sales_orders s ON s.id = l.so_id JOIN ws_items i ON i.id = l.item_id
     WHERE s.status IN ('new','confirmed') AND l.delivered_qty < l.qty AND NOT EXISTS (SELECT 1 FROM ws_boms b WHERE b.item_id = i.id AND b.status = 'active')`,
  );
  return {
    materials: [...need.values()].map((n) => ({ ...n, shortMilli: Math.max(0, n.needMilli - n.stockMilli) })).sort((a, b) => b.shortMilli - a.shortMilli || a.name.localeCompare(b.name, 'vi')),
    stages,
    orders: wos.map((w) => woRow(ctx, w)),
    missingBoms: missing.map((m) => ({ itemId: m.id, name: m.name, soCode: m.code })),
  };
}
