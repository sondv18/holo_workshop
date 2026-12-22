// SPDX-License-Identifier: GPL-3.0-or-later
// Định mức BOM có phiên bản (docs/02-dac-ta.md A4).
// - BOM cho 1 đơn vị bán thành phẩm / thành phẩm: thành phần (vật tư, bán thành phẩm) + tuyến công đoạn với thời
//   gian chuẩn (giây / sản phẩm). Mỗi lần sửa là một PHIÊN BẢN mới; chỉ sửa được bản nháp (BR-W06).
// - Mỗi sản phẩm có tối đa một phiên bản ĐANG ÁP DỤNG; kích hoạt bản mới thì bản cũ ngừng áp dụng, giá định mức của
//   sản phẩm cập nhật theo BOM (BR-W07). Lệnh đã lập giữ nguyên BOM đã chốt.
// - Không cho thành phần là chính nó hoặc tạo vòng (A cần B, B cần A) (BR-W08).
import type { z } from 'zod';
import type { BomDto, BomInput } from '@workshop/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Row } from '../../db/database.ts';
import { badRequest, conflict, notFound } from '../../core/errors.ts';
import { uuidv7 } from '../../core/ids.ts';
import { requireAny, requirePerm } from '../perm.ts';
import { userName, valueOf } from '../common.ts';
import { requireItem } from './stock.ts';
import { requireStage, stageCapacity } from './catalog.ts';

/** Giá định mức / 1 đơn vị của một thành phần: giá định mức khai báo, chưa có thì giá vốn bình quân tồn kho. */
export function componentStdCost(ctx: AppContext, itemId: string): number {
  const r = ctx.db.get<Row>(
    'SELECT i.std_cost, COALESCE(SUM(l.qty_left_milli), 0) AS q, COALESCE(SUM(l.qty_left_milli * l.unit_cost), 0) AS v FROM ws_items i LEFT JOIN ws_lots l ON l.item_id = i.id WHERE i.id = ? GROUP BY i.id',
    itemId,
  );
  if (!r) return 0;
  if (r.std_cost > 0) return r.std_cost;
  return r.q > 0 ? Math.round(r.v / r.q) : 0;
}

/** Chi phí giờ công / giờ máy định mức cho stdSec giây ở một công đoạn. */
export function opStdCost(ctx: AppContext, stage: Row, stdSec: number): { labor: number; machine: number } {
  const cap = stageCapacity(ctx, stage.id, stage.manual_capacity_min);
  return { labor: Math.round((stdSec * stage.labor_rate) / 3600), machine: Math.round((stdSec * cap.machineRate) / 3600) };
}

export function bomDto(ctx: AppContext, b: Row): BomDto {
  const item = requireItem(ctx, b.item_id);
  const lines = ctx.db
    .all<Row>('SELECT l.*, i.code, i.name, i.kind, i.unit FROM ws_bom_lines l JOIN ws_items i ON i.id = l.component_id WHERE l.bom_id = ? ORDER BY i.kind DESC, i.code', b.id)
    .map((l) => {
      const unitCost = componentStdCost(ctx, l.component_id);
      return { componentId: l.component_id, code: l.code, name: l.name, kind: l.kind, unit: l.unit, qtyMilli: l.qty_milli, unitCost, cost: valueOf(l.qty_milli, unitCost) };
    });
  const ops = ctx.db
    .all<Row>('SELECT o.*, s.name, s.is_qc, s.labor_rate, s.manual_capacity_min, s.id AS sid FROM ws_bom_ops o JOIN ws_stages s ON s.id = o.stage_id WHERE o.bom_id = ? ORDER BY o.seq', b.id)
    .map((o) => {
      const c = opStdCost(ctx, { id: o.sid, labor_rate: o.labor_rate, manual_capacity_min: o.manual_capacity_min }, o.std_sec);
      return { seq: o.seq, stageId: o.stage_id, stageName: o.name, isQc: !!o.is_qc, stdSec: o.std_sec, laborCost: c.labor, machineCost: c.machine };
    });
  const materialStd = lines.reduce((n, l) => n + l.cost, 0);
  const laborStd = ops.reduce((n, o) => n + o.laborCost, 0);
  const machineStd = ops.reduce((n, o) => n + o.machineCost, 0);
  return {
    id: b.id,
    itemId: b.item_id,
    itemCode: item.code,
    itemName: item.name,
    unit: item.unit,
    version: b.version,
    status: b.status,
    note: b.note,
    lines,
    ops,
    materialStd,
    laborStd,
    machineStd,
    stdUnitCost: materialStd + laborStd + machineStd,
    createdBy: userName(ctx, b.created_by),
    createdAt: b.created_at,
    activatedAt: b.activated_at ?? null,
  };
}

export function requireBom(ctx: AppContext, id: string): Row {
  const b = ctx.db.get<Row>('SELECT * FROM ws_boms WHERE id = ?', id);
  if (!b) throw notFound('Định mức');
  return b;
}

export function activeBom(ctx: AppContext, itemId: string): Row | null {
  return ctx.db.get<Row>("SELECT * FROM ws_boms WHERE item_id = ? AND status = 'active'", itemId) ?? null;
}

export function listBoms(ctx: AppContext, actor: Actor, itemId?: string): BomDto[] {
  requireAny(actor, ['production.view', 'bom.manage']);
  const rows = itemId
    ? ctx.db.all<Row>('SELECT * FROM ws_boms WHERE item_id = ? ORDER BY version DESC', itemId)
    : ctx.db.all<Row>("SELECT b.* FROM ws_boms b JOIN ws_items i ON i.id = b.item_id WHERE b.status <> 'archived' ORDER BY i.code, b.version DESC");
  return rows.map((b) => bomDto(ctx, b));
}

export function getBom(ctx: AppContext, actor: Actor, id: string): BomDto {
  requireAny(actor, ['production.view', 'bom.manage']);
  return bomDto(ctx, requireBom(ctx, id));
}

/** itemId có nằm trong cây thành phần (theo BOM đang áp dụng) của componentId không — chống vòng (BR-W08). */
function reaches(ctx: AppContext, componentId: string, itemId: string, seen = new Set<string>()): boolean {
  if (componentId === itemId) return true;
  if (seen.has(componentId)) return false;
  seen.add(componentId);
  const b = activeBom(ctx, componentId);
  if (!b) return false;
  for (const l of ctx.db.all<Row>('SELECT component_id FROM ws_bom_lines WHERE bom_id = ?', b.id)) if (reaches(ctx, l.component_id, itemId, seen)) return true;
  return false;
}

function validate(ctx: AppContext, i: z.infer<typeof BomInput>): Row {
  const item = requireItem(ctx, i.itemId);
  if (item.kind === 'material') throw badRequest('Vật tư mua về không có định mức, chỉ bán thành phẩm và thành phẩm');
  const ids = i.lines.map((l) => l.componentId);
  if (new Set(ids).size !== ids.length) throw badRequest('Một thành phần chỉ ghi một lần trong định mức');
  for (const l of i.lines) {
    const c = requireItem(ctx, l.componentId);
    if (c.kind === 'finished') throw badRequest(`${c.name} là thành phẩm, không dùng làm thành phần`);
    if (reaches(ctx, l.componentId, i.itemId)) throw conflict('BOM_CYCLE', `Định mức bị vòng: ${c.name} cần chính ${item.name}`);
  }
  for (const o of i.ops) {
    const s = requireStage(ctx, o.stageId);
    if (!s.active) throw badRequest(`Công đoạn ${s.name} đã ngừng dùng`);
  }
  return item;
}

function writeLines(ctx: AppContext, bomId: string, i: z.infer<typeof BomInput>): void {
  ctx.db.run('DELETE FROM ws_bom_lines WHERE bom_id = ?', bomId);
  ctx.db.run('DELETE FROM ws_bom_ops WHERE bom_id = ?', bomId);
  for (const l of i.lines) ctx.db.run('INSERT INTO ws_bom_lines(bom_id, component_id, qty_milli) VALUES (?,?,?)', bomId, l.componentId, l.qtyMilli);
  i.ops.forEach((o, n) => ctx.db.run('INSERT INTO ws_bom_ops(bom_id, seq, stage_id, std_sec) VALUES (?,?,?,?)', bomId, n + 1, o.stageId, o.stdSec));
}

/** Tạo phiên bản mới (bản nháp), số phiên bản = lớn nhất + 1. */
export function createBom(ctx: AppContext, actor: Actor, i: z.infer<typeof BomInput>): BomDto {
  requirePerm(actor, 'bom.manage');
  const id = uuidv7();
  ctx.db.tx(() => {
    const item = validate(ctx, i);
    const v = (ctx.db.get<Row>('SELECT COALESCE(MAX(version), 0) AS v FROM ws_boms WHERE item_id = ?', i.itemId)!.v as number) + 1;
    const now = ctx.now();
    ctx.db.run('INSERT INTO ws_boms(id, item_id, version, status, note, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', id, i.itemId, v, 'draft', i.note, actor.userId, now, now);
    writeLines(ctx, id, i);
    ctx.audit(actor, 'bom.create', 'bom', id, { item: item.name, version: v });
  });
  ctx.notify('catalog');
  return bomDto(ctx, requireBom(ctx, id));
}

/** Sửa bản nháp. Bản đang áp dụng / ngừng áp dụng thì phải tạo phiên bản mới (BR-W06). */
export function updateBom(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof BomInput>): BomDto {
  requirePerm(actor, 'bom.manage');
  ctx.db.tx(() => {
    const b = requireBom(ctx, id);
    if (b.status !== 'draft') throw conflict('BOM_LOCKED', 'Định mức đã áp dụng không sửa được, hãy tạo phiên bản mới');
    if (b.item_id !== i.itemId) throw badRequest('Không đổi sản phẩm của định mức');
    validate(ctx, i);
    writeLines(ctx, id, i);
    ctx.db.run('UPDATE ws_boms SET note = ?, updated_at = ? WHERE id = ?', i.note, ctx.now(), id);
    ctx.audit(actor, 'bom.update', 'bom', id, { lines: i.lines, ops: i.ops });
  });
  ctx.notify('catalog');
  return bomDto(ctx, requireBom(ctx, id));
}

/** Kích hoạt một phiên bản: bản đang áp dụng chuyển sang ngừng; giá định mức sản phẩm = giá theo BOM (BR-W07). */
export function activateBom(ctx: AppContext, actor: Actor, id: string): BomDto {
  requirePerm(actor, 'bom.manage');
  ctx.db.tx(() => {
    const b = requireBom(ctx, id);
    if (b.status === 'active') return;
    if (!ctx.db.get('SELECT 1 FROM ws_bom_ops WHERE bom_id = ?', id)) throw badRequest('Định mức chưa có công đoạn');
    // kiểm vòng lại với dữ liệu hiện tại
    for (const l of ctx.db.all<Row>('SELECT component_id FROM ws_bom_lines WHERE bom_id = ?', id)) {
      if (reaches(ctx, l.component_id, b.item_id)) throw conflict('BOM_CYCLE', 'Định mức bị vòng');
    }
    const now = ctx.now();
    const prev = activeBom(ctx, b.item_id);
    if (prev) ctx.db.run("UPDATE ws_boms SET status = 'archived', updated_at = ? WHERE id = ?", now, prev.id);
    ctx.db.run("UPDATE ws_boms SET status = 'active', activated_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    const dto = bomDto(ctx, requireBom(ctx, id));
    ctx.db.run('UPDATE ws_items SET std_cost = ?, updated_at = ? WHERE id = ?', dto.stdUnitCost, now, b.item_id);
    ctx.audit(actor, 'bom.activate', 'bom', id, { item: dto.itemName, version: b.version, previous: prev?.version ?? null, stdUnitCost: dto.stdUnitCost });
  });
  ctx.notify('catalog');
  return bomDto(ctx, requireBom(ctx, id));
}

/** Xóa bản nháp chưa dùng. */
export function deleteBom(ctx: AppContext, actor: Actor, id: string): { ok: true } {
  requirePerm(actor, 'bom.manage');
  ctx.db.tx(() => {
    const b = requireBom(ctx, id);
    if (b.status !== 'draft') throw conflict('BOM_LOCKED', 'Chỉ xóa được bản nháp');
    if (ctx.db.get('SELECT 1 FROM ws_work_orders WHERE bom_id = ?', id)) throw conflict('BOM_USED', 'Định mức đã dùng cho lệnh sản xuất');
    ctx.db.run('DELETE FROM ws_boms WHERE id = ?', id);
    ctx.audit(actor, 'bom.delete', 'bom', id, { version: b.version });
  });
  ctx.notify('catalog');
  return { ok: true };
}
