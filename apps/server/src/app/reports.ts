// SPDX-License-Identifier: GPL-3.0-or-later
// Nhật ký thao tác cần kiểm soát (người / thời điểm / lý do), mốc ngày theo múi giờ của xưởng, tiện ích Excel.
import ExcelJS from 'exceljs';
import type { z } from 'zod';
import { AUDIT_LABELS, translate, type AuditQuery, type AuditRowDto, type Lang } from '@workshop/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { requirePerm } from './perm.ts';
import { getShop } from './shop.ts';

/** Mốc nửa đêm (ms) của ngày làm việc theo múi giờ của xưởng (trống = giờ máy). */
export function dayStartMs(day: string, timezone?: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y!, (m ?? 1) - 1, d ?? 1);
  if (!timezone) return new Date(y!, (m ?? 1) - 1, d ?? 1).getTime();
  // Độ lệch của múi giờ tại thời điểm đó
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return guess - (asUtc - guess);
}

// ---------- lịch sử thao tác cần kiểm soát (người / thời điểm / lý do)
const AUDIT_KINDS: Record<string, string[]> = {
  cancel: ['so.cancel', 'wo.cancel'],
  discount: ['so.discount'],
  payment: ['so.payment', 'so.deliver'],
  refund: ['so.refund'],
  edit: ['so.edit', 'wo.edit', 'item.update', 'bom.activate', 'bom.update', 'bom.delete'],
  stock: ['stock.in', 'stock.scrap', 'stock.count', 'wo.over_issue', 'wo.release_short'],
  production: ['wo.create', 'wo.close', 'wo.scrap', 'qc.fail'],
};

export function auditList(ctx: AppContext, actor: Actor, q: z.infer<typeof AuditQuery>): AuditRowDto[] {
  requirePerm(actor, 'audit.view');
  const actions = q.kind === 'all' ? Object.values(AUDIT_KINDS).flat() : AUDIT_KINDS[q.kind]!;
  const where = [`a.action IN (${actions.map(() => '?').join(',')})`];
  const params: (string | number)[] = [...actions];
  const tz = getShop(ctx).timezone || undefined;
  if (q.from) {
    where.push('a.created_at >= ?');
    params.push(dayStartMs(q.from, tz));
  }
  if (q.to) {
    where.push('a.created_at < ?');
    params.push(dayStartMs(q.to, tz) + 86_400_000);
  }
  const rows = ctx.db.all<Row>(`SELECT a.*, u.full_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE ${where.join(' AND ')} ORDER BY a.created_at DESC LIMIT ?`, ...params, q.limit);
  return rows.map((r) => {
    let meta: Record<string, unknown> = {};
    try {
      meta = r.meta_json ? JSON.parse(r.meta_json) : {};
    } catch {
      /* bỏ qua */
    }
    const reason = String(meta.reason ?? '');
    const bits: string[] = [];
    for (const k of ['code', 'name', 'item', 'stage', 'from', 'qty', 'received', 'amount', 'discount', 'method', 'scrap', 'rework', 'std', 'actual', 'variance', 'delta', 'items', 'orders', 'version', 'issuedValue']) {
      if (meta[k] !== undefined && meta[k] !== null && meta[k] !== '') bits.push(`${k}=${Array.isArray(meta[k]) ? (meta[k] as unknown[]).join(',') : String(meta[k])}`);
    }
    return { id: r.id, action: r.action, entityType: r.entity_type, entityId: r.entity_id, user: r.full_name ?? '', reason, detail: bits.join(' · '), createdAt: r.created_at };
  });
}

// ---------- Excel
const MONEY = '#,##0';

export function sheet(wb: ExcelJS.Workbook, name: string, title: string, head: string[], rows: (string | number)[][], moneyCols: number[]) {
  const ws = wb.addWorksheet(name.slice(0, 31));
  ws.addRow([title]).font = { bold: true, size: 13 };
  ws.addRow([]);
  const h = ws.addRow(head);
  h.font = { bold: true };
  h.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  });
  for (const r of rows) ws.addRow(r);
  ws.columns.forEach((c, i) => {
    c.width = i === 0 ? 26 : 16;
    if (moneyCols.includes(i)) c.numFmt = MONEY;
  });
  return ws;
}

const fmtTime = (ms: number, tz?: string) =>
  new Intl.DateTimeFormat('vi-VN', { timeZone: tz || undefined, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(ms);

export async function auditXlsx(ctx: AppContext, actor: Actor, q: z.infer<typeof AuditQuery>, lang: Lang): Promise<Buffer> {
  const rows = auditList(ctx, actor, { ...q, limit: 5000 });
  const tr = (s: string) => translate(lang, s);
  const tz = getShop(ctx).timezone || undefined;
  const wb = new ExcelJS.Workbook();
  sheet(
    wb,
    tr('Lịch sử thao tác'),
    `${tr('Lịch sử sửa, hủy, giảm giá, thanh toán')} · ${getShop(ctx).name}`,
    [tr('Thời gian'), tr('Thao tác'), tr('Người thực hiện'), tr('Lý do'), tr('Chi tiết')],
    rows.map((r) => [fmtTime(r.createdAt, tz), tr(AUDIT_LABELS[r.action] ?? r.action), r.user, r.reason, r.detail]),
    [],
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
}
