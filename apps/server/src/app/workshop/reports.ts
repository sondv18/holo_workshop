// SPDX-License-Identifier: GPL-3.0-or-later
// Báo cáo xưởng (docs/02-dac-ta.md A8, BR-W27): tiến độ lệnh, năng suất theo công đoạn, công suất máy, tỷ lệ lỗi
// theo sản phẩm, giá thành thực tế so định mức (lệnh quyết toán trong kỳ), tồn dở dang hiện tại, bán hàng (doanh thu
// giao trong kỳ, giá vốn theo lô, lãi gộp, thu tiền, công nợ), giá trị hủy / phế liệu. Xuất Excel.
import ExcelJS from 'exceljs';
import { translate, WO_STATUS_LABELS, type Lang, type WorkshopReportDto, type WorkshopTodayDto } from '@workshop/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Row } from '../../db/database.ts';
import { badRequest } from '../../core/errors.ts';
import { requirePerm } from '../perm.ts';
import { getShop } from '../shop.ts';
import { dayStartMs, sheet } from '../reports.ts';
import { woCost, woDto, woMaterials, woOps } from './production.ts';

function range(ctx: AppContext, from: string, to: string) {
  if (from > to) throw badRequest('Từ ngày phải trước đến ngày');
  const tz = getShop(ctx).timezone || undefined;
  return { start: dayStartMs(from, tz), end: dayStartMs(to, tz) + 86_400_000 };
}
const rate = (bad: number, all: number) => (all > 0 ? Math.round((bad * 1000) / all) / 10 : 0);

export function workshopReport(ctx: AppContext, actor: Actor, from: string, to: string): WorkshopReportDto {
  requirePerm(actor, 'report.view');
  const { start, end } = range(ctx, from, to);
  const now = ctx.now();
  const days = Math.max(1, Math.round((end - start) / 86_400_000));

  // Tiến độ: lệnh theo ngày kế hoạch trong kỳ
  const wos = ctx.db.all<Row>('SELECT * FROM ws_work_orders WHERE plan_day >= ? AND plan_day <= ?', from, to);
  const cnt = (s: string) => wos.filter((w) => w.status === s).length;
  const open = ctx.db.all<Row>("SELECT w.*, i.name FROM ws_work_orders w JOIN ws_items i ON i.id = w.item_id WHERE w.status IN ('planned','released','in_progress') ORDER BY w.due_at");
  const lateOrders = open.filter((w) => w.due_at && now > w.due_at).map((w) => ({ id: w.id, code: w.code, itemName: w.name, dueAt: w.due_at, receivedQty: w.received_qty, qty: w.qty }));

  // Năng suất theo công đoạn (báo cáo sản lượng ghi trong kỳ)
  const stages = ctx.db
    .all<Row>(
      `SELECT o.stage_name AS name, SUM(r.good_qty) AS g, SUM(r.scrap_qty) AS s, SUM(r.rework_qty) AS rw, SUM(r.labor_min) AS lm, SUM(r.machine_min) AS mm
       FROM ws_op_reports r JOIN ws_wo_ops o ON o.id = r.op_id WHERE r.created_at >= ? AND r.created_at < ? GROUP BY o.stage_name ORDER BY MIN(o.seq), o.stage_name`,
      start,
      end,
    )
    .map((r) => ({ name: r.name, goodQty: r.g ?? 0, scrapQty: r.s ?? 0, reworkQty: r.rw ?? 0, laborMin: r.lm ?? 0, machineMin: r.mm ?? 0, perHour: r.lm > 0 ? Math.round(((r.g ?? 0) * 600) / r.lm) / 10 : 0, defectRate: rate(r.s ?? 0, (r.g ?? 0) + (r.s ?? 0)) }));

  // Công suất máy: giờ máy ghi nhận / năng lực trong kỳ
  const machines = ctx.db
    .all<Row>(
      `SELECT m.name, s.name AS stage_name, m.hours_per_day, COALESCE((SELECT SUM(machine_min) FROM ws_op_reports r WHERE r.machine_id = m.id AND r.created_at >= ? AND r.created_at < ?), 0) AS mm
       FROM ws_machines m JOIN ws_stages s ON s.id = m.stage_id WHERE m.status <> 'retired' ORDER BY s.sort, m.code`,
      start,
      end,
    )
    .map((m) => {
      const capacityMin = m.hours_per_day * 60 * days;
      return { name: m.name, stageName: m.stage_name, machineMin: m.mm, capacityMin, utilization: capacityMin > 0 ? Math.round((m.mm * 1000) / capacityMin) / 10 : 0 };
    });

  // Tỷ lệ lỗi theo sản phẩm: lỗi ở mọi công đoạn / (đạt ở công đoạn cuối + lỗi)
  const itemAgg = new Map<string, { name: string; unit: string; goodQty: number; scrapQty: number; reworkQty: number }>();
  for (const r of ctx.db.all<Row>(
    `SELECT i.name, i.unit, w.id AS wo_id, o.seq, (SELECT MAX(seq) FROM ws_wo_ops x WHERE x.wo_id = w.id) AS last_seq, SUM(r.good_qty) AS g, SUM(r.scrap_qty) AS s, SUM(r.rework_qty) AS rw
     FROM ws_op_reports r JOIN ws_wo_ops o ON o.id = r.op_id JOIN ws_work_orders w ON w.id = r.wo_id JOIN ws_items i ON i.id = w.item_id
     WHERE r.created_at >= ? AND r.created_at < ? GROUP BY w.id, o.seq`,
    start,
    end,
  )) {
    const a = itemAgg.get(r.name) ?? { name: r.name, unit: r.unit, goodQty: 0, scrapQty: 0, reworkQty: 0 };
    if (r.seq === r.last_seq) a.goodQty += r.g ?? 0;
    a.scrapQty += r.s ?? 0;
    a.reworkQty += r.rw ?? 0;
    itemAgg.set(r.name, a);
  }
  const items = [...itemAgg.values()].map((a) => ({ ...a, defectRate: rate(a.scrapQty, a.goodQty + a.scrapQty) })).sort((a, b) => b.defectRate - a.defectRate);

  // Giá thành: lệnh quyết toán trong kỳ
  const costs = ctx.db
    .all<Row>("SELECT w.*, i.name FROM ws_work_orders w JOIN ws_items i ON i.id = w.item_id WHERE w.status = 'closed' AND w.closed_at >= ? AND w.closed_at < ? ORDER BY w.closed_at", start, end)
    .map((w) => {
      const c = woCost(w, woMaterials(ctx, w), woOps(ctx, w));
      return { id: w.id, code: w.code, itemName: w.name, qty: w.qty, receivedQty: w.received_qty, std: c.std, actual: c.actual, variance: c.variance, unitStd: c.unitStd, unitActual: c.unitActual };
    });
  const costTotals = costs.reduce((a, c) => ({ std: a.std + c.std, actual: a.actual + c.actual, variance: a.variance + c.variance }), { std: 0, actual: 0, variance: 0 });

  // Dở dang hiện tại
  const wip = open
    .map((w) => {
      const d = woDto(ctx, w);
      return { id: w.id, code: w.code, itemName: w.name, wipQty: d.wipQty, value: d.cost.wipValue };
    })
    .filter((w) => w.wipQty > 0 || w.value > 0);

  // Bán hàng
  const dl = ctx.db.get<Row>('SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS a, COALESCE(SUM(cogs), 0) AS c FROM ws_deliveries WHERE created_at >= ? AND created_at < ?', start, end)!;
  const discount = ctx.db.get<Row>("SELECT COALESCE(SUM(discount), 0) AS s FROM ws_sales_orders WHERE status = 'delivered' AND delivered_at >= ? AND delivered_at < ?", start, end)!.s as number;
  const pay = ctx.db.get<Row>(
    "SELECT COALESCE(SUM(CASE WHEN kind = 'payment' THEN amount ELSE 0 END), 0) AS p, COALESCE(SUM(CASE WHEN kind = 'refund' THEN amount ELSE 0 END), 0) AS r FROM ws_so_payments WHERE created_at >= ? AND created_at < ?",
    start,
    end,
  )!;
  const debt = ctx.db
    .all<Row>(
      `SELECT MAX(0, (SELECT COALESCE(SUM(qty * unit_price), 0) FROM ws_so_lines l WHERE l.so_id = s.id) - s.discount
         - (SELECT COALESCE(SUM(CASE WHEN kind = 'payment' THEN amount ELSE -amount END), 0) FROM ws_so_payments p WHERE p.so_id = s.id)) AS due
       FROM ws_sales_orders s WHERE s.status <> 'cancelled'`,
    )
    .reduce((n, r) => n + (r.due as number), 0);
  const revenue = dl.a - discount;
  const scrapValue = -(ctx.db.get<Row>("SELECT COALESCE(SUM(amount), 0) AS s FROM ws_moves WHERE kind = 'scrap' AND created_at >= ? AND created_at < ?", start, end)!.s as number);
  return {
    from,
    to,
    progress: { planned: cnt('planned'), released: cnt('released'), inProgress: cnt('in_progress'), closed: cnt('closed'), cancelled: cnt('cancelled'), late: lateOrders.length },
    lateOrders,
    stages,
    machines,
    items,
    costs,
    costTotals,
    wip,
    wipValue: wip.reduce((n, w) => n + w.value, 0),
    sales: { deliveries: dl.n, revenue, cogs: dl.c, profit: revenue - dl.c, discount, payments: pay.p, refunds: pay.r, debt },
    scrapValue,
  };
}

export function workshopToday(ctx: AppContext, actor: Actor): WorkshopTodayDto {
  requirePerm(actor, 'report.view');
  const now = ctx.now();
  const open = ctx.db.all<Row>("SELECT * FROM ws_work_orders WHERE status IN ('planned','released','in_progress') ORDER BY COALESCE(due_at, 9e15)");
  const so = ctx.db.all<Row>("SELECT * FROM ws_sales_orders WHERE status IN ('new','confirmed') ORDER BY due_at");
  const low = ctx.db.all<Row>("SELECT i.min_milli, COALESCE((SELECT SUM(qty_left_milli) FROM ws_lots l WHERE l.item_id = i.id), 0) AS s FROM ws_items i WHERE i.active = 1 AND i.min_milli > 0").filter((r) => r.s < r.min_milli).length;
  const week = ctx.db.get<Row>('SELECT COALESCE(SUM(good_qty), 0) AS g, COALESCE(SUM(scrap_qty), 0) AS s FROM ws_op_reports WHERE created_at >= ?', now - 7 * 86_400_000)!;
  let wipValue = 0;
  const activeOps: WorkshopTodayDto['activeOps'] = [];
  for (const w of open) {
    const d = woDto(ctx, w);
    wipValue += d.cost.wipValue;
    if (w.status !== 'planned') for (const o of d.ops) if (o.waitingQty > 0) activeOps.push({ woId: w.id, woCode: w.code, itemName: d.itemName, stageName: o.stageName, waitingQty: o.waitingQty });
  }
  const lines = (id: string) => ctx.db.get<Row>('SELECT COALESCE(SUM(qty), 0) AS q, COALESCE(SUM(delivered_qty), 0) AS d FROM ws_so_lines WHERE so_id = ?', id)!;
  return {
    woOpen: open.length,
    woLate: open.filter((w) => w.due_at && now > w.due_at).length,
    soOpen: so.length,
    soDueSoon: so.filter((s) => s.due_at <= now + 2 * 86_400_000).length,
    lowItems: low,
    wipValue,
    defectRate7d: rate(week.s, week.g + week.s),
    nextDue: so.slice(0, 8).map((s) => {
      const l = lines(s.id);
      return { id: s.id, code: s.code, customerName: s.customer_name, dueAt: s.due_at, deliveredPct: l.q > 0 ? Math.round((l.d * 100) / l.q) : 0 };
    }),
    activeOps: activeOps.slice(0, 20),
  };
}

export async function workshopReportXlsx(ctx: AppContext, actor: Actor, from: string, to: string, lang: Lang): Promise<Buffer> {
  const r = workshopReport(ctx, actor, from, to);
  const tr = (s: string) => translate(lang, s);
  const title = `${getShop(ctx).name} · ${from} → ${to}`;
  const wb = new ExcelJS.Workbook();
  sheet(
    wb,
    tr('Tổng quan'),
    `${tr('Báo cáo xưởng')} ${title}`,
    [tr('Chỉ tiêu'), tr('Giá trị')],
    [
      [tr(WO_STATUS_LABELS.planned), r.progress.planned],
      [tr(WO_STATUS_LABELS.released), r.progress.released],
      [tr(WO_STATUS_LABELS.in_progress), r.progress.inProgress],
      [tr(WO_STATUS_LABELS.closed), r.progress.closed],
      [tr(WO_STATUS_LABELS.cancelled), r.progress.cancelled],
      [tr('Lệnh trễ hạn'), r.progress.late],
      [tr('Doanh thu giao hàng'), r.sales.revenue],
      [tr('Giá vốn hàng giao'), r.sales.cogs],
      [tr('Lãi gộp'), r.sales.profit],
      [tr('Giảm giá'), r.sales.discount],
      [tr('Đã thu'), r.sales.payments],
      [tr('Hoàn tiền'), r.sales.refunds],
      [tr('Công nợ khách hàng'), r.sales.debt],
      [tr('Giá trị dở dang'), r.wipValue],
      [tr('Giá trị hủy / phế liệu'), r.scrapValue],
    ],
    [],
  );
  sheet(wb, tr('Năng suất'), title, [tr('Công đoạn'), tr('Đạt'), tr('Lỗi'), tr('Làm lại'), tr('Giờ công (phút)'), tr('Giờ máy (phút)'), tr('Sản phẩm / giờ công'), tr('Tỷ lệ lỗi (%)')], r.stages.map((s) => [s.name, s.goodQty, s.scrapQty, s.reworkQty, s.laborMin, s.machineMin, s.perHour, s.defectRate]), []);
  sheet(wb, tr('Công suất máy'), title, [tr('Máy'), tr('Công đoạn'), tr('Giờ máy (phút)'), tr('Năng lực (phút)'), tr('Công suất (%)')], r.machines.map((m) => [m.name, m.stageName, m.machineMin, m.capacityMin, m.utilization]), []);
  sheet(wb, tr('Tỷ lệ lỗi'), title, [tr('Sản phẩm'), tr('Đạt'), tr('Lỗi'), tr('Làm lại'), tr('Tỷ lệ lỗi (%)')], r.items.map((i) => [i.name, i.goodQty, i.scrapQty, i.reworkQty, i.defectRate]), []);
  sheet(
    wb,
    tr('Giá thành'),
    title,
    [tr('Lệnh'), tr('Sản phẩm'), tr('Số lệnh'), tr('Đã nhập kho'), tr('Định mức'), tr('Thực tế'), tr('Chênh lệch'), tr('Giá thành định mức'), tr('Giá thành thực tế')],
    r.costs.map((c) => [c.code, c.itemName, c.qty, c.receivedQty, c.std, c.actual, c.variance, c.unitStd, c.unitActual]),
    [4, 5, 6, 7, 8],
  );
  sheet(wb, tr('Dở dang'), title, [tr('Lệnh'), tr('Sản phẩm'), tr('Số dở dang'), tr('Giá trị')], r.wip.map((w) => [w.code, w.itemName, w.wipQty, w.value]), [3]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
