// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệp vụ xưởng: mỗi mã BR-Wxx trong docs/02-dac-ta.md mục A9 có ít nhất một kiểm thử mang tên mã.
import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../apps/server/src/core/context.ts';
import type { BomDto, ItemDto, LotDto, SoDto, StageDto, WoDetailDto, WoDto } from '../packages/shared/src/index.ts';
import { Client, makeApp, setupOwner } from './helpers.ts';

let seq = 0;
const key = () => `k${++seq}-${Math.random().toString(36).slice(2)}`;

interface W {
  app: FastifyInstance;
  ctx: AppContext;
  c: Client;
  s1: StageDto;
  qc: StageDto;
  m1: string;
  a: ItemDto; // vật tư kg, 2 lô: 2 kg @ 9.000 (nhập trước) + 10 kg @ 11.000
  b: ItemDto; // vật tư cái, 100 @ 1.000
  f: ItemDto; // thành phẩm: 0,5 kg A + 2 B; công đoạn S1 60 giây → KCS 30 giây
  bom: BomDto;
  lotA1: LotDto;
  lotA2: LotDto;
}

async function makeShop(): Promise<W> {
  const { app, ctx } = await makeApp();
  let t = 1_767_000_000_000;
  ctx.opts.now = () => (t += 1000);
  const c = await setupOwner(app);
  const s1 = await c.ok<StageDto>('POST', '/stages', { code: 'S1', name: 'Gia công', sort: 1, laborRate: 36000 });
  const qc = await c.ok<StageDto>('POST', '/stages', { code: 'QC', name: 'Kiểm tra', sort: 2, laborRate: 36000, isQc: true, manualCapacityMin: 480 });
  const m1 = (await c.ok<{ id: string }>('POST', '/machines', { code: 'M1', name: 'Máy 1', stageId: s1.id, hoursPerDay: 8, ratePerHour: 72000 })).id;
  const a = await c.ok<ItemDto>('POST', '/items', { code: 'A', name: 'Vật tư A', kind: 'material', unit: 'kg', stdCost: 10000, minMilli: 3000 });
  const b = await c.ok<ItemDto>('POST', '/items', { code: 'B', name: 'Vật tư B', kind: 'material', unit: 'cái', stdCost: 1000 });
  const f = await c.ok<ItemDto>('POST', '/items', { code: 'F', name: 'Thành phẩm F', kind: 'finished', unit: 'cái', salePrice: 20000 });
  const lotA1 = await c.ok<LotDto>('POST', '/lots', { clientKey: key(), itemId: a.id, qtyMilli: 2000, unitCost: 9000, supplier: 'NCC 1', supplierLot: 'X-1' });
  const lotA2 = await c.ok<LotDto>('POST', '/lots', { clientKey: key(), itemId: a.id, qtyMilli: 10000, unitCost: 11000, supplier: 'NCC 1', supplierLot: 'X-2' });
  await c.ok('POST', '/lots', { clientKey: key(), itemId: b.id, qtyMilli: 100000, unitCost: 1000 });
  const draft = await c.ok<BomDto>('POST', '/boms', {
    itemId: f.id,
    lines: [
      { componentId: a.id, qtyMilli: 500 },
      { componentId: b.id, qtyMilli: 2000 },
    ],
    ops: [
      { stageId: s1.id, stdSec: 60 },
      { stageId: qc.id, stdSec: 30 },
    ],
  });
  const bom = await c.ok<BomDto>('POST', `/boms/${draft.id}/activate`);
  return { app, ctx, c, s1, qc, m1, a, b, f, bom, lotA1, lotA2 };
}

async function loginAs(w: W, username: string, role: string): Promise<Client> {
  // Mật khẩu chỉ dùng trong test (cơ sở dữ liệu tạm trong bộ nhớ)
  const password = `${username}-${Math.random().toString(36).slice(2)}`;
  await w.c.ok('POST', '/users', { username, fullName: username, role, password });
  const cl = new Client(w.app);
  await cl.login(username, password);
  return cl;
}

const newWo = (w: W, qty = 10, extra: Record<string, unknown> = {}) => w.c.ok<WoDto>('POST', '/work-orders', { clientKey: key(), itemId: w.f.id, qty, planDay: '2026-01-01', ...extra });
const op = (wo: WoDto, i: number) => wo.ops[i]!.id;

/** Lệnh 10 cái đã phát, cấp đủ, gia công 10 đạt, kiểm tra 9 đạt 1 lỗi, nhập kho 9. */
async function runWo(w: W): Promise<WoDto> {
  let wo = await newWo(w);
  await w.c.ok('POST', `/work-orders/${wo.id}/release`, { clientKey: key() });
  await w.c.ok('POST', `/work-orders/${wo.id}/issue`, { clientKey: key() });
  await w.c.ok('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 0), goodQty: 10, machineId: w.m1, machineMin: 10, laborMin: 10 });
  await w.c.ok('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 1), goodQty: 9, scrapQty: 1, laborMin: 5, reason: 'Nứt mặt' });
  wo = await w.c.ok<WoDto>('POST', `/work-orders/${wo.id}/receive`, { clientKey: key(), qty: 9 });
  return wo;
}

describe('Danh mục, kho theo lô', () => {
  it('BR-W01 mã mặt hàng không trùng; vật tư không có định mức', async () => {
    const w = await makeShop();
    const r = await w.c.req('POST', '/items', { code: 'a', name: 'Trùng mã', kind: 'material', unit: 'kg' });
    expect(r.statusCode).toBe(409);
    const r2 = await w.c.req('POST', '/boms', { itemId: w.a.id, lines: [], ops: [{ stageId: w.s1.id, stdSec: 10 }] });
    expect(r2.statusCode).toBe(422);
    const items = await w.c.ok<ItemDto[]>('GET', '/items?kind=material');
    const a = items.find((i) => i.id === w.a.id)!;
    expect(a.stockMilli).toBe(12000);
    expect(a.value).toBe(2 * 9000 + 10 * 11000);
  });

  it('BR-W03 không lô nào âm; BR-W05 hủy / kiểm kê bắt buộc lý do', async () => {
    const w = await makeShop();
    expect((await w.c.req('POST', `/lots/${w.lotA1.id}/adjust`, { clientKey: key(), kind: 'scrap', qtyMilli: 500, reason: '' })).statusCode).toBe(422);
    expect((await w.c.req('POST', `/lots/${w.lotA1.id}/adjust`, { clientKey: key(), kind: 'scrap', qtyMilli: 5000, reason: 'Ẩm mốc' })).statusCode).toBe(409);
    const scrap = await w.c.ok<LotDto>('POST', `/lots/${w.lotA1.id}/adjust`, { clientKey: key(), kind: 'scrap', qtyMilli: 500, reason: 'Ẩm mốc' });
    expect(scrap.qtyLeftMilli).toBe(1500);
    const count = await w.c.ok<LotDto>('POST', `/lots/${w.lotA1.id}/adjust`, { clientKey: key(), kind: 'count', qtyMilli: 1400, reason: 'Kiểm kê cuối tháng' });
    expect(count.qtyLeftMilli).toBe(1400);
    const audit = await w.c.ok<{ action: string; reason: string }[]>('GET', '/audit?kind=stock');
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['stock.scrap', 'stock.count']));
  });

  it('BR-W04 cấp theo lô hết hạn trước rồi nhập trước, bỏ lô đã hết hạn', async () => {
    const w = await makeShop();
    const now = w.ctx.now();
    // lô C có hạn gần (nhập sau nhưng hết hạn trước) — phải lấy trước lô A1
    const lotC = await w.c.ok<LotDto>('POST', '/lots', { clientKey: key(), itemId: w.a.id, qtyMilli: 1000, unitCost: 8000, expiresAt: now + 86_400_000 });
    let wo = await newWo(w, 4);
    await w.c.ok('POST', `/work-orders/${wo.id}/release`, { clientKey: key() });
    wo = await w.c.ok<WoDto>('POST', `/work-orders/${wo.id}/issue`, { clientKey: key() });
    const a = wo.materials.find((m) => m.itemId === w.a.id)!;
    expect(a.issuedMilli).toBe(2000);
    expect(a.lots.map((l) => [l.lotCode, l.qtyMilli])).toEqual([
      [w.lotA1.code, 1000],
      [lotC.code, 1000],
    ]);
    expect(a.actualAmount).toBe(8000 + 9000);
    // lô hết hạn không cấp được
    w.ctx.opts.now = () => now + 2 * 86_400_000;
    const expired = await w.c.ok<LotDto>('POST', '/lots', { clientKey: key(), itemId: w.b.id, qtyMilli: 1000, unitCost: 1000, expiresAt: now + 3 * 86_400_000 });
    w.ctx.opts.now = () => now + 4 * 86_400_000;
    const wo2 = await newWo(w, 1);
    await w.c.ok('POST', `/work-orders/${wo2.id}/release`, { clientKey: key() });
    const r = await w.c.req('POST', `/work-orders/${wo2.id}/issue`, { clientKey: key(), lines: [{ itemId: w.b.id, qtyMilli: 1000, lotId: expired.id }] });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('LOT_EXPIRED');
  });
});

describe('Định mức BOM có phiên bản', () => {
  it('BR-W06 chỉ sửa được bản nháp, bản đang áp dụng phải tạo phiên bản mới', async () => {
    const w = await makeShop();
    const body = { itemId: w.f.id, lines: [{ componentId: w.a.id, qtyMilli: 600 }], ops: [{ stageId: w.s1.id, stdSec: 60 }] };
    const r = await w.c.req('PUT', `/boms/${w.bom.id}`, body);
    expect(r.statusCode).toBe(409);
    const v2 = await w.c.ok<BomDto>('POST', '/boms', body);
    expect(v2.version).toBe(2);
    expect(v2.status).toBe('draft');
    const edited = await w.c.ok<BomDto>('PUT', `/boms/${v2.id}`, { ...body, lines: [{ componentId: w.a.id, qtyMilli: 700 }] });
    expect(edited.lines[0]!.qtyMilli).toBe(700);
  });

  it('BR-W07 kích hoạt bản mới: bản cũ ngừng, giá định mức cập nhật, lệnh đã lập giữ BOM cũ', async () => {
    const w = await makeShop();
    // giá định mức v1: vật tư 5.000 + 2.000; giờ công (60 + 30 giây × 10 đ/giây) 900; giờ máy 60 × 20 = 1.200
    expect(w.bom.materialStd).toBe(7000);
    expect(w.bom.laborStd).toBe(900);
    expect(w.bom.machineStd).toBe(1200);
    expect(w.bom.stdUnitCost).toBe(9100);
    const old = await newWo(w, 2);
    const v2 = await w.c.ok<BomDto>('POST', '/boms', { itemId: w.f.id, lines: [{ componentId: w.a.id, qtyMilli: 1000 }], ops: [{ stageId: w.s1.id, stdSec: 60 }] });
    await w.c.ok('POST', `/boms/${v2.id}/activate`);
    const all = await w.c.ok<BomDto[]>('GET', `/boms?itemId=${w.f.id}`);
    expect(all.find((b) => b.id === w.bom.id)!.status).toBe('archived');
    const f = (await w.c.ok<ItemDto[]>('GET', '/items?kind=finished')).find((i) => i.id === w.f.id)!;
    expect(f.stdCost).toBe(10000 + 600 + 1200);
    expect(f.activeBomVersion).toBe(2);
    const keep = await w.c.ok<WoDetailDto>('GET', `/work-orders/${old.id}`);
    expect(keep.wo.bomVersion).toBe(1);
    expect(keep.wo.materials.map((m) => m.requiredMilli)).toEqual([1000, 4000]);
  });

  it('BR-W08 không cho định mức tự chứa hoặc bị vòng', async () => {
    const w = await makeShop();
    const s = await w.c.ok<ItemDto>('POST', '/items', { code: 'S', name: 'Bán thành phẩm S', kind: 'semi', unit: 'cái' });
    const t = await w.c.ok<ItemDto>('POST', '/items', { code: 'T', name: 'Bán thành phẩm T', kind: 'semi', unit: 'cái' });
    const ops = [{ stageId: w.s1.id, stdSec: 10 }];
    const bs = await w.c.ok<BomDto>('POST', '/boms', { itemId: s.id, lines: [{ componentId: t.id, qtyMilli: 1000 }], ops });
    await w.c.ok('POST', `/boms/${bs.id}/activate`);
    const self = await w.c.req('POST', '/boms', { itemId: t.id, lines: [{ componentId: t.id, qtyMilli: 1000 }], ops });
    expect(self.statusCode).toBe(409);
    const cycle = await w.c.req('POST', '/boms', { itemId: t.id, lines: [{ componentId: s.id, qtyMilli: 1000 }], ops });
    expect(cycle.statusCode).toBe(409);
    expect(cycle.json().code).toBe('BOM_CYCLE');
  });
});

describe('Lệnh sản xuất', () => {
  it('BR-W09 lập lệnh cần định mức đang áp dụng; vật tư cần và tuyến công đoạn chốt vào lệnh', async () => {
    const w = await makeShop();
    const g = await w.c.ok<ItemDto>('POST', '/items', { code: 'G', name: 'Thành phẩm G', kind: 'finished', unit: 'cái' });
    const r = await w.c.req('POST', '/work-orders', { clientKey: key(), itemId: g.id, qty: 1, planDay: '2026-01-01' });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('NO_BOM');
    const wo = await newWo(w, 10);
    expect(wo.code).toMatch(/^LS\d{10}$/);
    expect(wo.status).toBe('planned');
    expect(wo.materials.map((m) => [m.code, m.requiredMilli])).toEqual([
      ['A', 5000],
      ['B', 20000],
    ]);
    expect(wo.ops.map((o) => [o.stageName, o.inputQty])).toEqual([
      ['Gia công', 10],
      ['Kiểm tra', 0],
    ]);
    expect(wo.cost.unitStd).toBe(9100);
  });

  it('BR-W10 phát lệnh kiểm vật tư: thiếu thì chặn, có quyền và lý do thì vẫn phát', async () => {
    const w = await makeShop();
    const big = await newWo(w, 30); // cần 15 kg A, có 12
    const r = await w.c.req('POST', `/work-orders/${big.id}/release`, { clientKey: key() });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('SHORTAGE');
    expect(r.json().details[0].name).toBe('Vật tư A');
    expect((await w.c.req('POST', `/work-orders/${big.id}/release`, { clientKey: key(), override: true })).statusCode).toBe(422);
    const planner = await loginAs(w, 'kehoach', 'planner');
    expect((await planner.req('POST', `/work-orders/${big.id}/release`, { clientKey: key(), override: true, reason: 'Hàng về chiều nay' })).statusCode).toBe(403);
    const ok = await w.c.ok<WoDto>('POST', `/work-orders/${big.id}/release`, { clientKey: key(), override: true, reason: 'Hàng về chiều nay' });
    expect(ok.status).toBe('released');
    const audit = await w.c.ok<{ action: string; reason: string }[]>('GET', '/audit?kind=stock');
    expect(audit.find((a) => a.action === 'wo.release_short')!.reason).toBe('Hàng về chiều nay');
  });

  it('BR-W11 cấp vật tư theo lô, cấp vượt định mức phải có lý do', async () => {
    const w = await makeShop();
    let wo = await newWo(w, 10);
    expect((await w.c.req('POST', `/work-orders/${wo.id}/issue`, { clientKey: key() })).statusCode).toBe(409); // chưa phát
    await w.c.ok('POST', `/work-orders/${wo.id}/release`, { clientKey: key() });
    wo = await w.c.ok<WoDto>('POST', `/work-orders/${wo.id}/issue`, { clientKey: key() });
    const a = wo.materials.find((m) => m.itemId === w.a.id)!;
    expect(a.issuedMilli).toBe(5000);
    expect(a.actualAmount).toBe(2 * 9000 + 3 * 11000);
    expect((await w.c.req('POST', `/work-orders/${wo.id}/issue`, { clientKey: key() })).json().code).toBe('NOTHING_TO_ISSUE');
    const over = await w.c.req('POST', `/work-orders/${wo.id}/issue`, { clientKey: key(), lines: [{ itemId: w.a.id, qtyMilli: 500 }] });
    expect(over.statusCode).toBe(422);
    wo = await w.c.ok<WoDto>('POST', `/work-orders/${wo.id}/issue`, { clientKey: key(), lines: [{ itemId: w.a.id, qtyMilli: 500 }], reason: 'Cắt hỏng một tấm' });
    expect(wo.materials.find((m) => m.itemId === w.a.id)!.issuedMilli).toBe(5500);
    const items = await w.c.ok<ItemDto[]>('GET', '/items?kind=material');
    expect(items.find((i) => i.id === w.a.id)!.stockMilli).toBe(12000 - 5500);
  });

  it('BR-W12 trả vật tư thừa về đúng lô, không trả quá số đã cấp', async () => {
    const w = await makeShop();
    let wo = await newWo(w, 10);
    await w.c.ok('POST', `/work-orders/${wo.id}/release`, { clientKey: key() });
    wo = await w.c.ok<WoDto>('POST', `/work-orders/${wo.id}/issue`, { clientKey: key() });
    const tooMuch = await w.c.req('POST', `/work-orders/${wo.id}/return`, { clientKey: key(), lines: [{ lotId: w.lotA1.id, qtyMilli: 2500 }] });
    expect(tooMuch.statusCode).toBe(409);
    wo = await w.c.ok<WoDto>('POST', `/work-orders/${wo.id}/return`, { clientKey: key(), lines: [{ lotId: w.lotA2.id, qtyMilli: 1000 }], reason: 'Thừa' });
    const a = wo.materials.find((m) => m.itemId === w.a.id)!;
    expect(a.issuedMilli).toBe(4000);
    expect(a.actualAmount).toBe(2 * 9000 + 2 * 11000);
    const lots = await w.c.ok<LotDto[]>('GET', `/lots?itemId=${w.a.id}`);
    expect(lots.find((l) => l.id === w.lotA2.id)!.qtyLeftMilli).toBe(8000);
  });

  it('BR-W13 sản lượng chảy theo tuyến: đạt + lỗi không vượt số chờ, công đoạn sau nhận số đạt của công đoạn trước', async () => {
    const w = await makeShop();
    let wo = await newWo(w, 10);
    await w.c.ok('POST', `/work-orders/${wo.id}/release`, { clientKey: key() });
    expect((await w.c.req('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 0), goodQty: 11 })).statusCode).toBe(409);
    wo = await w.c.ok<WoDto>('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 0), goodQty: 6, laborMin: 6 });
    expect(wo.status).toBe('in_progress');
    expect(wo.ops[0]!.waitingQty).toBe(4);
    expect(wo.ops[1]!.inputQty).toBe(6);
    const r = await w.c.req('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 1), goodQty: 7 });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('OVER_INPUT');
    wo = await w.c.ok<WoDto>('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 1), goodQty: 5, reworkQty: 1, reason: 'Xước nhẹ, chà lại' });
    expect(wo.ops[1]!.waitingQty).toBe(1); // số làm lại vẫn chờ ở công đoạn
    expect(wo.ops[1]!.reworkQty).toBe(1);
    expect(wo.wipQty).toBe(4 + 1 + 5);
  });

  it('BR-W14 có lỗi / làm lại phải ghi lý do; công đoạn kiểm tra chất lượng cần quyền kiểm tra', async () => {
    const w = await makeShop();
    const wo = await newWo(w, 10);
    await w.c.ok('POST', `/work-orders/${wo.id}/release`, { clientKey: key() });
    expect((await w.c.req('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 0), goodQty: 8, scrapQty: 2 })).statusCode).toBe(422);
    const worker = await loginAs(w, 'congnhan', 'worker');
    await worker.ok('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 0), goodQty: 8, scrapQty: 2, reason: 'Cưa lệch' });
    expect((await worker.req('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 1), goodQty: 8 })).statusCode).toBe(403);
    const qc = await loginAs(w, 'kcs', 'qc');
    const done = await qc.ok<WoDto>('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 1), goodQty: 8 });
    expect(done.goodQty).toBe(8);
    expect(done.scrapQty).toBe(2);
    const audit = await w.c.ok<{ action: string; reason: string }[]>('GET', '/audit?kind=production');
    expect(audit.find((a) => a.action === 'wo.scrap')!.reason).toBe('Cưa lệch');
  });

  it('BR-W15 nhập kho thành phẩm chỉ từ số đạt ở công đoạn cuối, sinh lô với giá định mức', async () => {
    const w = await makeShop();
    let wo = await newWo(w, 10);
    await w.c.ok('POST', `/work-orders/${wo.id}/release`, { clientKey: key() });
    await w.c.ok('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 0), goodQty: 10 });
    await w.c.ok('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 1), goodQty: 4 });
    const noIssue = await w.c.req('POST', `/work-orders/${wo.id}/receive`, { clientKey: key(), qty: 4 });
    expect(noIssue.json().code).toBe('NOT_ISSUED');
    await w.c.ok('POST', `/work-orders/${wo.id}/issue`, { clientKey: key() });
    expect((await w.c.req('POST', `/work-orders/${wo.id}/receive`, { clientKey: key(), qty: 5 })).json().code).toBe('NOT_READY');
    wo = await w.c.ok<WoDto>('POST', `/work-orders/${wo.id}/receive`, { clientKey: key(), qty: 4 });
    expect(wo.receivedQty).toBe(4);
    expect(wo.progress).toBe(40);
    expect(wo.lots).toHaveLength(1);
    const lot = (await w.c.ok<LotDto[]>('GET', `/lots?itemId=${w.f.id}`))[0]!;
    expect(lot.qtyLeftMilli).toBe(4000);
    expect(lot.unitCost).toBe(9100);
    expect(lot.source).toBe('output');
    expect(lot.woCode).toBe(wo.code);
  });

  it('BR-W16 quyết toán: nhập thiếu / còn dở dang phải có lý do, sau quyết toán lệnh khóa', async () => {
    const w = await makeShop();
    const wo = await runWo(w);
    expect((await w.c.req('POST', `/work-orders/${wo.id}/close`, { clientKey: key() })).statusCode).toBe(422);
    const closed = await w.c.ok<WoDto>('POST', `/work-orders/${wo.id}/close`, { clientKey: key(), reason: '1 cái lỗi bỏ' });
    expect(closed.status).toBe('closed');
    expect((await w.c.req('POST', `/work-orders/${wo.id}/report`, { clientKey: key(), opId: op(wo, 0), laborMin: 1 })).json().code).toBe('WO_CLOSED');
    expect((await w.c.req('POST', `/work-orders/${wo.id}/issue`, { clientKey: key(), lines: [{ itemId: w.b.id, qtyMilli: 1000 }], reason: 'x' })).json().code).toBe('WO_CLOSED');
  });

  it('BR-W17 giá thành thực tế so định mức, cập nhật giá lô thành phẩm khi quyết toán', async () => {
    const w = await makeShop();
    const wo = await runWo(w);
    // vật tư 51.000 + 20.000; giờ công 10 phút + 5 phút × 600 đ/phút; giờ máy 10 phút × 1.200 đ/phút
    expect(wo.cost.materialActual).toBe(71000);
    expect(wo.cost.laborActual).toBe(9000);
    expect(wo.cost.machineActual).toBe(12000);
    expect(wo.cost.actual).toBe(92000);
    expect(wo.cost.wipValue).toBe(92000 - 9 * 9100);
    const closed = await w.c.ok<WoDto>('POST', `/work-orders/${wo.id}/close`, { clientKey: key(), reason: '1 cái lỗi' });
    expect(closed.cost.std).toBe(9 * 9100);
    expect(closed.cost.variance).toBe(92000 - 81900);
    expect(closed.cost.unitActual).toBe(Math.round(92000 / 9));
    expect(closed.cost.wipValue).toBe(0);
    const lot = (await w.c.ok<LotDto[]>('GET', `/lots?itemId=${w.f.id}`))[0]!;
    expect(lot.unitCost).toBe(10222);
    // người không có quyền xem giá thành không thấy tiền
    const worker = await loginAs(w, 'cn2', 'worker');
    const seen = await worker.ok<WoDetailDto>('GET', `/work-orders/${wo.id}`);
    expect(seen.wo.cost.actual).toBe(0);
  });

  it('BR-W18 hủy lệnh cần lý do; lệnh đã nhập kho thì không hủy mà phải quyết toán', async () => {
    const w = await makeShop();
    const wo = await newWo(w, 3);
    expect((await w.c.req('POST', `/work-orders/${wo.id}/cancel`, { reason: '' })).statusCode).toBe(422);
    const c = await w.c.ok<WoDto>('POST', `/work-orders/${wo.id}/cancel`, { reason: 'Khách đổi mẫu' });
    expect(c.status).toBe('cancelled');
    const done = await runWo(w);
    expect((await w.c.req('POST', `/work-orders/${done.id}/cancel`, { reason: 'x' })).json().code).toBe('WO_RECEIVED');
  });

  it('BR-W19 kế hoạch: vật tư còn cần so với tồn, tải công đoạn so với năng lực', async () => {
    const w = await makeShop();
    await newWo(w, 30); // cần 15 kg A, 60 B; gia công 30 × 60 giây = 30 phút; kiểm tra 15 phút
    const p = await w.c.ok<{ materials: { code: string; needMilli: number; shortMilli: number }[]; stages: { name: string; loadMin: number; capacityMinPerDay: number; days: number }[] }>('GET', '/plan');
    expect(p.materials.find((m) => m.code === 'A')).toMatchObject({ needMilli: 15000, shortMilli: 3000 });
    expect(p.materials.find((m) => m.code === 'B')).toMatchObject({ needMilli: 60000, shortMilli: 0 });
    expect(p.stages.find((s) => s.name === 'Gia công')).toMatchObject({ loadMin: 30, capacityMinPerDay: 480 });
    expect(p.stages.find((s) => s.name === 'Kiểm tra')).toMatchObject({ loadMin: 15, capacityMinPerDay: 480 });
  });
});

describe('Đơn hàng, giao hàng, thu tiền', () => {
  const so = (w: W, qty = 5, extra: Record<string, unknown> = {}) =>
    w.c.ok<SoDto>('POST', '/sales-orders', { clientKey: key(), customerName: 'Công ty X', dueAt: w.ctx.now() + 5 * 86_400_000, lines: [{ itemId: w.f.id, qty }], ...extra });

  it('BR-W20 giá chốt theo giá bán; đổi giá / giảm giá cần quyền và lý do', async () => {
    const w = await makeShop();
    const o = await so(w, 5);
    expect(o.code).toMatch(/^DH\d{10}$/);
    expect(o.total).toBe(100000);
    const sales = await loginAs(w, 'kdoanh', 'sales');
    expect((await sales.req('POST', '/sales-orders', { clientKey: key(), customerName: 'Y', dueAt: w.ctx.now() + 86_400_000, lines: [{ itemId: w.f.id, qty: 1, unitPrice: 15000 }] })).statusCode).toBe(403);
    expect((await w.c.req('POST', '/sales-orders', { clientKey: key(), customerName: 'Y', dueAt: w.ctx.now() + 86_400_000, discount: 5000, lines: [{ itemId: w.f.id, qty: 1 }] })).statusCode).toBe(422);
    const d = await so(w, 1, { discount: 5000, discountReason: 'Khách quen' });
    expect(d.total).toBe(15000);
    expect((await w.c.req('POST', '/sales-orders', { clientKey: key(), customerName: 'Y', dueAt: w.ctx.now() + 86_400_000, lines: [{ itemId: w.a.id, qty: 1 }] })).statusCode).toBe(422);
  });

  it('BR-W21 sửa đơn bắt buộc lý do, đơn đã giao không sửa được', async () => {
    const w = await makeShop();
    const o = await so(w, 5);
    const body = { customerName: 'Công ty X', dueAt: o.dueAt, lines: [{ id: o.lines[0]!.id, itemId: w.f.id, qty: 6 }] };
    expect((await w.c.req('PUT', `/sales-orders/${o.id}`, body)).statusCode).toBe(422);
    const e = await w.c.ok<SoDto>('PUT', `/sales-orders/${o.id}`, { ...body, reason: 'Khách đặt thêm' });
    expect(e.total).toBe(120000);
    expect(e.events.find((x) => x.action === 'edit')!.reason).toBe('Khách đặt thêm');
  });

  it('BR-W22 lập lệnh từ đơn: số thiếu = đặt − đã giao − tồn − đang có lệnh', async () => {
    const w = await makeShop();
    await runWo(w); // tồn 9 thành phẩm
    const o = await so(w, 15);
    expect((await w.c.req('POST', `/sales-orders/${o.id}/plan`, { clientKey: key() })).json().code).toBe('SO_NOT_CONFIRMED');
    await w.c.ok('POST', `/sales-orders/${o.id}/confirm`);
    const r = await w.c.ok<{ created: string[]; so: SoDto }>('POST', `/sales-orders/${o.id}/plan`, { clientKey: key() });
    expect(r.created).toHaveLength(1);
    expect(r.so.workOrders[0]!.qty).toBe(6);
    expect(r.so.lines[0]!.plannedQty).toBe(6);
    const again = await w.c.ok<{ created: string[] }>('POST', `/sales-orders/${o.id}/plan`, { clientKey: key() });
    expect(again.created).toHaveLength(0);
  });

  it('BR-W23 thu không vượt số còn phải thu; hoàn tiền cần quyền và lý do', async () => {
    const w = await makeShop();
    const o = await so(w, 5);
    expect((await w.c.req('POST', `/sales-orders/${o.id}/payments`, { clientKey: key(), method: 'cash', amount: 100001 })).json().code).toBe('OVERPAY');
    const p = await w.c.ok<SoDto>('POST', `/sales-orders/${o.id}/payments`, { clientKey: key(), method: 'transfer', amount: 40000 });
    expect(p.paid).toBe(40000);
    expect(p.due).toBe(60000);
    const sales = await loginAs(w, 'kd2', 'sales');
    expect((await sales.req('POST', `/sales-orders/${o.id}/payments`, { clientKey: key(), kind: 'refund', method: 'cash', amount: 1000, reason: 'x' })).statusCode).toBe(403);
    expect((await w.c.req('POST', `/sales-orders/${o.id}/payments`, { clientKey: key(), kind: 'refund', method: 'cash', amount: 1000 })).statusCode).toBe(422);
    expect((await w.c.req('POST', `/sales-orders/${o.id}/payments`, { clientKey: key(), kind: 'refund', method: 'cash', amount: 50000, reason: 'x' })).json().code).toBe('OVER_REFUND');
  });

  it('BR-W24 giao hàng từ lô thành phẩm, không quá số phải giao, kho thiếu thì chặn, giao đủ thì đóng đơn', async () => {
    const w = await makeShop();
    await runWo(w); // 9 thành phẩm giá lô 9.100
    const o = await so(w, 10);
    const line = o.lines[0]!.id;
    expect((await w.c.req('POST', `/sales-orders/${o.id}/deliver`, { clientKey: key(), lines: [{ lineId: line, qty: 1 }] })).json().code).toBe('SO_NOT_CONFIRMED');
    await w.c.ok('POST', `/sales-orders/${o.id}/confirm`);
    expect((await w.c.req('POST', `/sales-orders/${o.id}/deliver`, { clientKey: key(), lines: [{ lineId: line, qty: 10 }] })).json().code).toBe('SHORTAGE');
    expect((await w.c.req('POST', `/sales-orders/${o.id}/deliver`, { clientKey: key(), lines: [{ lineId: line, qty: 11 }] })).json().code).toBe('OVER_DELIVER');
    const d = await w.c.ok<{ so: SoDto; delivery: { code: string; amount: number; cogs: number; lines: { lots: { code: string }[] }[] } }>('POST', `/sales-orders/${o.id}/deliver`, {
      clientKey: key(),
      lines: [{ lineId: line, qty: 9 }],
      receiver: 'Anh B',
    });
    expect(d.delivery.code).toMatch(/^PG\d{10}$/);
    expect(d.delivery.amount).toBe(180000);
    expect(d.delivery.cogs).toBe(9 * 9100);
    expect(d.delivery.lines[0]!.lots).toHaveLength(1);
    expect(d.so.status).toBe('confirmed');
    expect(d.so.lines[0]!.deliveredQty).toBe(9);
    // làm thêm 1 rồi giao nốt → đơn đã giao đủ
    await runWo(w);
    const last = await w.c.ok<{ so: SoDto }>('POST', `/sales-orders/${o.id}/deliver`, { clientKey: key(), lines: [{ lineId: line, qty: 1 }] });
    expect(last.so.status).toBe('delivered');
    expect(last.so.due).toBe(200000);
  });

  it('BR-W25 hủy đơn: chưa giao, đã thu thì hoàn trước; lệnh còn kế hoạch hủy theo', async () => {
    const w = await makeShop();
    const o = await so(w, 5);
    await w.c.ok('POST', `/sales-orders/${o.id}/confirm`);
    const pl = await w.c.ok<{ so: SoDto }>('POST', `/sales-orders/${o.id}/plan`, { clientKey: key() });
    await w.c.ok('POST', `/sales-orders/${o.id}/payments`, { clientKey: key(), method: 'cash', amount: 10000 });
    expect((await w.c.req('POST', `/sales-orders/${o.id}/cancel`, { reason: 'Khách hủy' })).json().code).toBe('SO_PAID');
    await w.c.ok('POST', `/sales-orders/${o.id}/payments`, { clientKey: key(), kind: 'refund', method: 'cash', amount: 10000, reason: 'Khách hủy' });
    const c = await w.c.ok<SoDto>('POST', `/sales-orders/${o.id}/cancel`, { reason: 'Khách hủy' });
    expect(c.status).toBe('cancelled');
    const wo = await w.c.ok<WoDetailDto>('GET', `/work-orders/${pl.so.workOrders[0]!.id}`);
    expect(wo.wo.status).toBe('cancelled');
  });
});

describe('Truy xuất, báo cáo, kiểm soát chung', () => {
  it('BR-W26 truy xuất lô: ngược tới lô vật tư và nhà cung cấp, xuôi tới khách hàng đã nhận', async () => {
    const w = await makeShop();
    const wo = await runWo(w);
    const o = await w.c.ok<SoDto>('POST', '/sales-orders', { clientKey: key(), customerName: 'Công ty Z', dueAt: w.ctx.now() + 86_400_000, lines: [{ itemId: w.f.id, qty: 2 }] });
    await w.c.ok('POST', `/sales-orders/${o.id}/confirm`);
    await w.c.ok('POST', `/sales-orders/${o.id}/deliver`, { clientKey: key(), lines: [{ lineId: o.lines[0]!.id, qty: 2 }] });
    const back = await w.c.ok<{ roots: any[] }>('GET', `/trace?code=${wo.lots[0]!.code}`);
    const root = back.roots[0];
    expect(root.madeFrom.woCode).toBe(wo.code);
    expect(root.madeFrom.inputs.map((i: any) => i.supplierLot).sort()).toEqual(['', 'X-1', 'X-2']);
    expect(root.deliveries[0].customerName).toBe('Công ty Z');
    // xuôi từ số lô nhà cung cấp tới khách
    const fwd = await w.c.ok<{ roots: any[] }>('GET', '/trace?code=X-1');
    expect(fwd.roots[0].usedIn[0].woCode).toBe(wo.code);
    expect(fwd.roots[0].usedIn[0].outputs[0].deliveries[0].customerName).toBe('Công ty Z');
  });

  it('BR-W27 báo cáo: năng suất, tỷ lệ lỗi, giá thành, dở dang, lãi gộp; xuất Excel', async () => {
    const w = await makeShop();
    const wo = await runWo(w);
    await w.c.ok('POST', `/work-orders/${wo.id}/close`, { clientKey: key(), reason: 'Lỗi 1' });
    const o = await w.c.ok<SoDto>('POST', '/sales-orders', { clientKey: key(), customerName: 'Z', dueAt: w.ctx.now() + 86_400_000, lines: [{ itemId: w.f.id, qty: 3 }] });
    await w.c.ok('POST', `/sales-orders/${o.id}/confirm`);
    await w.c.ok('POST', `/sales-orders/${o.id}/deliver`, { clientKey: key(), lines: [{ lineId: o.lines[0]!.id, qty: 3 }] });
    const wip = await newWo(w, 4);
    await w.c.ok('POST', `/work-orders/${wip.id}/release`, { clientKey: key() });
    await w.c.ok('POST', `/work-orders/${wip.id}/issue`, { clientKey: key() });
    const r = await w.c.ok<any>('GET', '/reports?from=2025-01-01&to=2027-12-31');
    expect(r.items[0]).toMatchObject({ name: 'Thành phẩm F', goodQty: 9, scrapQty: 1, defectRate: 10 });
    expect(r.stages.find((s: any) => s.name === 'Gia công')).toMatchObject({ goodQty: 10, laborMin: 10, perHour: 60 });
    expect(r.costTotals).toEqual({ std: 81900, actual: 92000, variance: 10100 });
    expect(r.sales.revenue).toBe(60000);
    expect(r.sales.cogs).toBe(3 * 10222);
    expect(r.sales.profit).toBe(60000 - 30666);
    expect(r.sales.debt).toBe(60000);
    expect(r.wip[0]).toMatchObject({ code: wip.code, wipQty: 4 });
    expect(r.wipValue).toBe(2 * 11000 + 8000);
    expect(r.machines.find((m: any) => m.name === 'Máy 1').machineMin).toBe(10);
    const x = await w.c.req('GET', '/reports/export?from=2025-01-01&to=2027-12-31');
    expect(x.statusCode).toBe(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
  });

  it('BR-W28 ca thu tiền: tiền mặt dự kiến = đầu ca + thu − hoàn, ghi chênh lệch', async () => {
    const w = await makeShop();
    await w.c.ok('POST', '/shifts/open', { openingCash: 500000 });
    const o = await w.c.ok<SoDto>('POST', '/sales-orders', { clientKey: key(), customerName: 'Z', dueAt: w.ctx.now() + 86_400_000, lines: [{ itemId: w.f.id, qty: 5 }] });
    await w.c.ok('POST', `/sales-orders/${o.id}/payments`, { clientKey: key(), method: 'cash', amount: 60000 });
    await w.c.ok('POST', `/sales-orders/${o.id}/payments`, { clientKey: key(), method: 'transfer', amount: 30000 });
    await w.c.ok('POST', `/sales-orders/${o.id}/payments`, { clientKey: key(), kind: 'refund', method: 'cash', amount: 10000, reason: 'Trả lại tiền thừa' });
    const cur = await w.c.ok<{ shift: { expectedCash: number; summary: { transfer: number; receipts: number; refunds: number } } }>('GET', '/shifts/current');
    expect(cur.shift.expectedCash).toBe(550000);
    expect(cur.shift.summary).toMatchObject({ transfer: 30000, receipts: 2, refunds: 1 });
    const closed = await w.c.ok<{ diff: number }>('POST', '/shifts/close', { countedCash: 549000, note: 'Thiếu 1.000' });
    expect(closed.diff).toBe(-1000);
  });

  it('BR-W29 cùng client_key không tạo trùng lệnh, cấp vật tư, sản lượng, đơn, khoản thu, phiếu giao', async () => {
    const w = await makeShop();
    const k1 = key();
    const a = await w.c.ok<WoDto>('POST', '/work-orders', { clientKey: k1, itemId: w.f.id, qty: 2, planDay: '2026-01-01' });
    const b = await w.c.ok<WoDto>('POST', '/work-orders', { clientKey: k1, itemId: w.f.id, qty: 2, planDay: '2026-01-01' });
    expect(b.id).toBe(a.id);
    await w.c.ok('POST', `/work-orders/${a.id}/release`, { clientKey: key() });
    const ik = key();
    await w.c.ok('POST', `/work-orders/${a.id}/issue`, { clientKey: ik });
    const again = await w.c.ok<WoDto>('POST', `/work-orders/${a.id}/issue`, { clientKey: ik });
    expect(again.materials.find((m) => m.itemId === w.a.id)!.issuedMilli).toBe(1000);
    const rk = key();
    await w.c.ok('POST', `/work-orders/${a.id}/report`, { clientKey: rk, opId: op(a, 0), goodQty: 2 });
    const r2 = await w.c.ok<WoDto>('POST', `/work-orders/${a.id}/report`, { clientKey: rk, opId: op(a, 0), goodQty: 2 });
    expect(r2.ops[0]!.goodQty).toBe(2);
    const sk = key();
    const s1 = await w.c.ok<SoDto>('POST', '/sales-orders', { clientKey: sk, customerName: 'Z', dueAt: w.ctx.now() + 86_400_000, lines: [{ itemId: w.f.id, qty: 1 }] });
    const s2 = await w.c.ok<SoDto>('POST', '/sales-orders', { clientKey: sk, customerName: 'Z', dueAt: w.ctx.now() + 86_400_000, lines: [{ itemId: w.f.id, qty: 1 }] });
    expect(s2.id).toBe(s1.id);
    const pk = key();
    await w.c.ok('POST', `/sales-orders/${s1.id}/payments`, { clientKey: pk, method: 'cash', amount: 5000 });
    const p2 = await w.c.ok<SoDto>('POST', `/sales-orders/${s1.id}/payments`, { clientKey: pk, method: 'cash', amount: 5000 });
    expect(p2.paid).toBe(5000);
  });

  it('BR-W30 nhật ký thao tác ghi người, thời điểm, lý do; nhân viên không xem được nhật ký', async () => {
    const w = await makeShop();
    const wo = await newWo(w, 2);
    await w.c.ok('PUT', `/work-orders/${wo.id}`, { qty: 3, planDay: '2026-01-02', reason: 'Khách thêm 1' });
    await w.c.ok('POST', `/work-orders/${wo.id}/cancel`, { reason: 'Đổi kế hoạch' });
    const rows = await w.c.ok<{ action: string; user: string; reason: string }[]>('GET', '/audit');
    expect(rows.find((r) => r.action === 'wo.edit')).toMatchObject({ user: 'Chủ', reason: 'Khách thêm 1' });
    expect(rows.find((r) => r.action === 'wo.cancel')).toMatchObject({ reason: 'Đổi kế hoạch' });
    const worker = await loginAs(w, 'cn3', 'worker');
    expect((await worker.req('GET', '/audit')).statusCode).toBe(403);
    const x = await w.c.req('GET', '/audit/export');
    expect(x.statusCode).toBe(200);
  });

  it('BR-W02 phân quyền theo vai trò ở máy chủ', async () => {
    const w = await makeShop();
    const worker = await loginAs(w, 'cn4', 'worker');
    expect((await worker.req('POST', '/work-orders', { clientKey: key(), itemId: w.f.id, qty: 1, planDay: '2026-01-01' })).statusCode).toBe(403);
    expect((await worker.req('GET', '/sales-orders')).statusCode).toBe(403);
    expect((await worker.req('POST', '/lots', { clientKey: key(), itemId: w.a.id, qtyMilli: 1000, unitCost: 1 })).statusCode).toBe(403);
    const store = await loginAs(w, 'kho', 'storekeeper');
    expect((await store.req('POST', '/lots', { clientKey: key(), itemId: w.a.id, qtyMilli: 1000, unitCost: 1 })).statusCode).toBe(200);
    expect((await store.req('POST', '/boms', { itemId: w.f.id, lines: [], ops: [{ stageId: w.s1.id, stdSec: 1 }] })).statusCode).toBe(403);
    const sales = await loginAs(w, 'kd3', 'sales');
    expect((await sales.req('GET', '/reports?from=2026-01-01&to=2026-01-31')).statusCode).toBe(403);
  });

  it('dữ liệu mẫu tạo được một lần và chạy trọn luồng đơn → lệnh → giao', async () => {
    const { app } = await makeApp();
    const c = await setupOwner(app);
    const r = await c.ok<{ items: number }>('POST', '/demo/seed');
    expect(r.items).toBe(11);
    expect((await c.req('POST', '/demo/seed')).statusCode).toBe(409);
    const so = (await c.ok<{ id: string }[]>('GET', '/sales-orders'))[0]!;
    await c.ok('POST', `/sales-orders/${so.id}/confirm`);
    const p = await c.ok<{ created: string[] }>('POST', `/sales-orders/${so.id}/plan`, { clientKey: key() });
    expect(p.created).toHaveLength(2);
    // chỉ thiếu bán thành phẩm (chưa làm) — lập lệnh cho bán thành phẩm trước
    const plan = await c.ok<{ materials: { name: string; kind: string; shortMilli: number }[] }>('GET', '/plan');
    expect(plan.materials.filter((m) => m.shortMilli > 0).map((m) => [m.name, m.kind, m.shortMilli])).toEqual([['Mặt ghế đã chà nhám', 'semi', 10000]]);
  });
});
