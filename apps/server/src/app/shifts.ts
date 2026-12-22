// SPDX-License-Identifier: GPL-3.0-or-later
// Ca thu tiền & đối soát cuối ca (kiểm soát chung, BR-W28): mở ca với tiền đầu ca, đóng ca với tiền đếm được.
// Tiền mặt dự kiến = đầu ca + thu tiền mặt − hoàn tiền mặt của đơn hàng trong ca; chênh lệch ghi nhật ký.
// Một xưởng một ca mở tại một thời điểm.
import type { z } from 'zod';
import type { CloseShiftInput, OpenShiftInput, ShiftDto, ShiftSummaryDto } from '@workshop/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { genCode, nextDailySeq, userName } from './common.ts';
import { requirePerm } from './perm.ts';
import { shopDay } from './shop.ts';

function summary(ctx: AppContext, from: number, to: number, openingCash: number): ShiftSummaryDto {
  const sum = (kind: string, method: string) =>
    ctx.db.get<Row>('SELECT COALESCE(SUM(amount), 0) AS s FROM ws_so_payments WHERE kind = ? AND method = ? AND created_at >= ? AND created_at < ?', kind, method, from, to)!.s as number;
  const net = (m: string) => sum('payment', m) - sum('refund', m);
  const n = (kind: string) => ctx.db.get<Row>('SELECT COUNT(*) AS n FROM ws_so_payments WHERE kind = ? AND created_at >= ? AND created_at < ?', kind, from, to)!.n as number;
  const cashIn = sum('payment', 'cash');
  const cashRefund = sum('refund', 'cash');
  return {
    cashIn,
    cashRefund,
    transfer: net('transfer'),
    qr: net('qr'),
    card: net('card'),
    receipts: n('payment'),
    refunds: n('refund'),
    deliveries: ctx.db.get<Row>('SELECT COUNT(*) AS n FROM ws_deliveries WHERE created_at >= ? AND created_at < ?', from, to)!.n as number,
    expectedCash: openingCash + cashIn - cashRefund,
  };
}

function shiftDto(ctx: AppContext, r: Row): ShiftDto {
  const s: ShiftSummaryDto = r.status === 'closed' && r.summary_json ? JSON.parse(r.summary_json) : summary(ctx, r.opened_at, ctx.now() + 1, r.opening_cash);
  return {
    id: r.id,
    code: r.code,
    status: r.status,
    openingCash: r.opening_cash,
    countedCash: r.counted_cash ?? null,
    expectedCash: r.status === 'closed' ? r.expected_cash : s.expectedCash,
    diff: r.counted_cash === null || r.counted_cash === undefined ? null : r.counted_cash - r.expected_cash,
    note: r.note,
    openedBy: userName(ctx, r.opened_by),
    openedAt: r.opened_at,
    closedBy: r.closed_by ? userName(ctx, r.closed_by) : null,
    closedAt: r.closed_at ?? null,
    summary: s,
  };
}

export function currentShift(ctx: AppContext, actor: Actor): ShiftDto | null {
  requirePerm(actor, 'shift.manage');
  const r = ctx.db.get<Row>("SELECT * FROM cash_shifts WHERE status = 'open' ORDER BY opened_at DESC LIMIT 1");
  return r ? shiftDto(ctx, r) : null;
}

export function listShifts(ctx: AppContext, actor: Actor): ShiftDto[] {
  requirePerm(actor, 'shift.manage');
  return ctx.db.all<Row>('SELECT * FROM cash_shifts ORDER BY opened_at DESC LIMIT 60').map((r) => shiftDto(ctx, r));
}

export function openShift(ctx: AppContext, actor: Actor, i: z.infer<typeof OpenShiftInput>): ShiftDto {
  requirePerm(actor, 'shift.manage');
  let id = '';
  ctx.db.tx(() => {
    if (ctx.db.get("SELECT 1 FROM cash_shifts WHERE status = 'open'")) throw conflict('SHIFT_OPEN', 'Đang có ca chưa đóng');
    const day = shopDay(ctx);
    id = uuidv7();
    ctx.db.run('INSERT INTO cash_shifts(id, code, status, opening_cash, note, opened_by, opened_at) VALUES (?,?,?,?,?,?,?)', id, genCode('CA', day, nextDailySeq(ctx, 'shift', day)), 'open', i.openingCash, i.note, actor.userId, ctx.now());
    ctx.audit(actor, 'shift.open', 'shift', id, i);
  });
  ctx.notify('shift');
  return shiftDto(ctx, ctx.db.get<Row>('SELECT * FROM cash_shifts WHERE id = ?', id)!);
}

/** Đóng ca: lưu tiền đếm được, số dự kiến, chênh lệch và bảng tổng hợp lúc đóng. */
export function closeShift(ctx: AppContext, actor: Actor, i: z.infer<typeof CloseShiftInput>): ShiftDto {
  requirePerm(actor, 'shift.manage');
  let id = '';
  ctx.db.tx(() => {
    const r = ctx.db.get<Row>("SELECT * FROM cash_shifts WHERE status = 'open' ORDER BY opened_at DESC LIMIT 1");
    if (!r) throw notFound('Ca đang mở');
    id = r.id;
    const now = ctx.now();
    const s = summary(ctx, r.opened_at, now + 1, r.opening_cash);
    ctx.db.run(
      "UPDATE cash_shifts SET status = 'closed', counted_cash = ?, expected_cash = ?, summary_json = ?, note = ?, closed_by = ?, closed_at = ? WHERE id = ?",
      i.countedCash,
      s.expectedCash,
      JSON.stringify(s),
      i.note,
      actor.userId,
      now,
      id,
    );
    ctx.audit(actor, 'shift.close', 'shift', id, { counted: i.countedCash, expected: s.expectedCash, diff: i.countedCash - s.expectedCash, reason: i.note });
  });
  ctx.notify('shift');
  return shiftDto(ctx, ctx.db.get<Row>('SELECT * FROM cash_shifts WHERE id = ?', id)!);
}
