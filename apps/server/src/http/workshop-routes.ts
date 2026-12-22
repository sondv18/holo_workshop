// SPDX-License-Identifier: GPL-3.0-or-later
// API riêng của xưởng: mặt hàng, kho theo lô, công đoạn & máy, định mức BOM, lệnh sản xuất, kế hoạch, đơn hàng &
// giao hàng, truy xuất lô, báo cáo. Quyền kiểm ở tầng nghiệp vụ (app/workshop/*).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  BomInput,
  CancelWoInput,
  CloseWoInput,
  CreateWoInput,
  DeliverInput,
  IssueInput,
  ItemInput,
  LotAdjustInput,
  LotQuery,
  MachineInput,
  MoveQuery,
  OpReportInput,
  RangeQuery,
  ReceiptInput,
  ReceiveInput,
  ReleaseWoInput,
  ReturnInput,
  SoCancelInput,
  SoEditInput,
  SoInput,
  SoPaymentInput,
  SoQuery,
  StageInput,
  WoEditInput,
  WoQuery,
} from '@workshop/shared';
import type { Actor, AppContext } from '../core/context.ts';
import { unauthorized } from '../core/errors.ts';
import * as stock from '../app/workshop/stock.ts';
import * as catalog from '../app/workshop/catalog.ts';
import * as bom from '../app/workshop/bom.ts';
import * as production from '../app/workshop/production.ts';
import * as sales from '../app/workshop/sales.ts';
import * as tracing from '../app/workshop/trace.ts';
import * as wreports from '../app/workshop/reports.ts';
import * as demo from '../app/demo.ts';
import { reqLang } from './app.ts';

const actorOf = (req: FastifyRequest): Actor => {
  if (!req.actor) throw unauthorized();
  return req.actor;
};
const Id = z.object({ id: z.string().min(1).max(64) });
const Key = z.object({ clientKey: z.string().min(1).max(64) });
const xlsx = (reply: FastifyReply, name: string, buf: Buffer) =>
  reply
    .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
    .send(buf);

export async function registerWorkshopRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const P = '/api/v1';
  const id = (req: FastifyRequest) => Id.parse(req.params).id;

  // ---------- mặt hàng (vật tư, bán thành phẩm, thành phẩm)
  app.get(`${P}/items`, async (req) => stock.listItems(ctx, actorOf(req), z.object({ kind: z.enum(['material', 'semi', 'finished']).optional(), q: z.string().max(60).optional() }).parse(req.query)));
  app.post(`${P}/items`, async (req) => stock.saveItem(ctx, actorOf(req), null, ItemInput.parse(req.body)));
  app.put(`${P}/items/:id`, async (req) => stock.saveItem(ctx, actorOf(req), id(req), ItemInput.parse(req.body)));

  // ---------- kho theo lô
  app.get(`${P}/lots`, async (req) => stock.listLots(ctx, actorOf(req), LotQuery.parse(req.query)));
  app.post(`${P}/lots`, async (req) => stock.receipt(ctx, actorOf(req), ReceiptInput.parse(req.body)));
  app.post(`${P}/lots/:id/adjust`, async (req) => stock.adjustLot(ctx, actorOf(req), id(req), LotAdjustInput.parse(req.body)));
  app.get(`${P}/moves`, async (req) => stock.listMoves(ctx, actorOf(req), MoveQuery.parse(req.query)));

  // ---------- công đoạn & máy
  app.get(`${P}/stages`, async (req) => catalog.listStages(ctx, actorOf(req)));
  app.post(`${P}/stages`, async (req) => catalog.saveStage(ctx, actorOf(req), null, StageInput.parse(req.body)));
  app.put(`${P}/stages/:id`, async (req) => catalog.saveStage(ctx, actorOf(req), id(req), StageInput.parse(req.body)));
  app.get(`${P}/machines`, async (req) => catalog.listMachines(ctx, actorOf(req)));
  app.post(`${P}/machines`, async (req) => catalog.saveMachine(ctx, actorOf(req), null, MachineInput.parse(req.body)));
  app.put(`${P}/machines/:id`, async (req) => catalog.saveMachine(ctx, actorOf(req), id(req), MachineInput.parse(req.body)));

  // ---------- định mức BOM
  app.get(`${P}/boms`, async (req) => bom.listBoms(ctx, actorOf(req), z.object({ itemId: z.string().max(64).optional() }).parse(req.query).itemId));
  app.post(`${P}/boms`, async (req) => bom.createBom(ctx, actorOf(req), BomInput.parse(req.body)));
  app.get(`${P}/boms/:id`, async (req) => bom.getBom(ctx, actorOf(req), id(req)));
  app.put(`${P}/boms/:id`, async (req) => bom.updateBom(ctx, actorOf(req), id(req), BomInput.parse(req.body)));
  app.post(`${P}/boms/:id/activate`, async (req) => bom.activateBom(ctx, actorOf(req), id(req)));
  app.delete(`${P}/boms/:id`, async (req) => bom.deleteBom(ctx, actorOf(req), id(req)));

  // ---------- lệnh sản xuất
  app.get(`${P}/work-orders`, async (req) => production.listWos(ctx, actorOf(req), WoQuery.parse(req.query)));
  app.post(`${P}/work-orders`, async (req) => production.createWo(ctx, actorOf(req), CreateWoInput.parse(req.body)));
  app.get(`${P}/work-orders/:id`, async (req) => production.getWo(ctx, actorOf(req), id(req)));
  app.put(`${P}/work-orders/:id`, async (req) => production.editWo(ctx, actorOf(req), id(req), WoEditInput.parse(req.body)));
  app.post(`${P}/work-orders/:id/release`, async (req) => production.releaseWo(ctx, actorOf(req), id(req), ReleaseWoInput.parse(req.body)));
  app.post(`${P}/work-orders/:id/issue`, async (req) => production.issueMaterials(ctx, actorOf(req), id(req), IssueInput.parse(req.body)));
  app.post(`${P}/work-orders/:id/return`, async (req) => production.returnMaterials(ctx, actorOf(req), id(req), ReturnInput.parse(req.body)));
  app.post(`${P}/work-orders/:id/report`, async (req) => production.reportOp(ctx, actorOf(req), id(req), OpReportInput.parse(req.body)));
  app.post(`${P}/work-orders/:id/receive`, async (req) => production.receiveOutput(ctx, actorOf(req), id(req), ReceiveInput.parse(req.body)));
  app.post(`${P}/work-orders/:id/close`, async (req) => production.closeWo(ctx, actorOf(req), id(req), CloseWoInput.parse(req.body)));
  app.post(`${P}/work-orders/:id/cancel`, async (req) => production.cancelWo(ctx, actorOf(req), id(req), CancelWoInput.parse(req.body).reason));
  app.get(`${P}/plan`, async (req) => production.plan(ctx, actorOf(req)));

  // ---------- đơn hàng & giao hàng
  app.get(`${P}/sales-orders`, async (req) => sales.listSos(ctx, actorOf(req), SoQuery.parse(req.query)));
  app.post(`${P}/sales-orders`, async (req) => sales.createSo(ctx, actorOf(req), SoInput.parse(req.body)));
  app.get(`${P}/sales-orders/:id`, async (req) => sales.getSo(ctx, actorOf(req), id(req)));
  app.put(`${P}/sales-orders/:id`, async (req) => sales.editSo(ctx, actorOf(req), id(req), SoEditInput.parse(req.body)));
  app.post(`${P}/sales-orders/:id/confirm`, async (req) => sales.confirmSo(ctx, actorOf(req), id(req)));
  app.post(`${P}/sales-orders/:id/plan`, async (req) => sales.planFromSo(ctx, actorOf(req), id(req), Key.parse(req.body).clientKey));
  app.post(`${P}/sales-orders/:id/payments`, async (req) => sales.paySo(ctx, actorOf(req), id(req), SoPaymentInput.parse(req.body)));
  app.post(`${P}/sales-orders/:id/deliver`, async (req) => sales.deliverSo(ctx, actorOf(req), id(req), DeliverInput.parse(req.body)));
  app.post(`${P}/sales-orders/:id/cancel`, async (req) => sales.cancelSo(ctx, actorOf(req), id(req), SoCancelInput.parse(req.body)));
  app.get(`${P}/deliveries/:id`, async (req) => sales.getDelivery(ctx, actorOf(req), id(req)));

  // ---------- truy xuất lô
  app.get(`${P}/trace`, async (req) => tracing.trace(ctx, actorOf(req), z.object({ code: z.string().max(80) }).parse(req.query).code));

  // ---------- báo cáo
  app.get(`${P}/dashboard`, async (req) => wreports.workshopToday(ctx, actorOf(req)));
  app.get(`${P}/reports`, async (req) => {
    const r = RangeQuery.parse(req.query);
    return wreports.workshopReport(ctx, actorOf(req), r.from, r.to);
  });
  app.get(`${P}/reports/export`, async (req, reply) => {
    const r = RangeQuery.parse(req.query);
    return xlsx(reply, `bao-cao-xuong_${r.from}_${r.to}.xlsx`, await wreports.workshopReportXlsx(ctx, actorOf(req), r.from, r.to, reqLang(req)));
  });

  app.post(`${P}/demo/seed`, async (req) => demo.seedDemo(ctx, actorOf(req)));
}
