// SPDX-License-Identifier: GPL-3.0-or-later
// Hàm dùng chung: sinh mã theo ngày, tên người dùng.
import type { AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';

/** Số thứ tự tăng dần theo ngày cho một loại mã (lệnh, lô, đơn, phiếu giao). Gọi trong transaction. */
export function nextDailySeq(ctx: AppContext, scope: string, day: string): number {
  const key = `seq:${scope}:${day}`;
  const cur = Number(ctx.getMeta(key) ?? '0') + 1;
  ctx.setMeta(key, String(cur));
  return cur;
}

/** Mã hiển thị: tiền tố + yyMMdd + 4 số, vd LS2612160007. */
export function genCode(prefix: string, day: string, seq: number): string {
  return `${prefix}${day.slice(2).replace(/-/g, '')}${String(seq).padStart(4, '0')}`;
}

export function userName(ctx: AppContext, id: string | null | undefined): string {
  if (!id) return '';
  return (ctx.db.get<Row>('SELECT full_name FROM users WHERE id = ?', id)?.full_name as string) ?? '';
}

/** Giá trị của qtyMilli (phần nghìn đơn vị) theo đơn giá / 1 đơn vị, làm tròn đồng. */
export const valueOf = (qtyMilli: number, unitCost: number) => Math.round((qtyMilli * unitCost) / 1000);
