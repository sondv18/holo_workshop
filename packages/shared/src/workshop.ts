// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệp vụ xưởng sản xuất (docs/02-dac-ta.md phần A). LÕI DÙNG LẠI cho HOLO Construction / HOLO Farm:
//   vật tư theo lô (ws_items, ws_lots, ws_moves) — định mức BOM có phiên bản (ws_boms) — công đoạn & máy
//   (ws_stages, ws_machines) — lệnh sản xuất (ws_work_orders + ws_wo_materials + ws_wo_ops + ws_op_reports)
//   — giá thành thực tế so định mức — đơn hàng & giao hàng (ws_sales_orders) — truy xuất lô.
// Tiền: số nguyên đồng. Số lượng kho: số nguyên phần nghìn đơn vị (milli, 1,5 kg = 1500). Số lượng sản phẩm trên
// lệnh / đơn: số nguyên đơn vị. Thời gian: mili-giây UTC, hiển thị theo giờ máy. Thời gian chuẩn: giây / 1 sản phẩm.
import { z } from 'zod';
import { PAY_METHODS } from './common.ts';

const str = (max: number) => z.string().trim().max(max);
const money = z.coerce.number().int().min(0).max(100_000_000_000);
const qty = z.coerce.number().int().min(1).max(1_000_000);
const qty0 = z.coerce.number().int().min(0).max(1_000_000);
const milli = z.coerce.number().int().min(0).max(1_000_000_000_000);
const ms = z.coerce.number().int().min(0).max(32_503_680_000_000); // trước năm 3000
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const key = str(64).min(1);

// ======================================================================== danh mục: vật tư, bán thành phẩm, thành phẩm
export const ITEM_KINDS = ['material', 'semi', 'finished'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export const ITEM_KIND_LABELS: Record<ItemKind, string> = { material: 'Vật tư', semi: 'Bán thành phẩm', finished: 'Thành phẩm' };

export const ItemInput = z.object({
  code: str(30).min(1, 'Nhập mã'),
  name: str(120).min(1, 'Nhập tên'),
  kind: z.enum(ITEM_KINDS),
  unit: str(20).min(1, 'Nhập đơn vị'),
  minMilli: milli.default(0), // tồn tối thiểu (cảnh báo)
  stdCost: money.default(0), // giá định mức / 1 đơn vị (vật tư); bán thành phẩm, thành phẩm tự tính khi kích hoạt BOM
  salePrice: money.default(0), // giá bán / 1 đơn vị (thành phẩm)
  shelfDays: z.coerce.number().int().min(0).max(3650).default(0), // hạn dùng của lô (ngày), 0 = không theo dõi hạn
  note: str(300).default(''),
  active: z.boolean().default(true),
});
export interface ItemDto {
  id: string;
  code: string;
  name: string;
  kind: ItemKind;
  unit: string;
  stockMilli: number; // tổng còn của các lô
  value: number; // giá trị tồn theo giá lô
  avgCost: number; // đồng / 1 đơn vị (giá trị / tồn)
  minMilli: number;
  low: boolean;
  stdCost: number;
  salePrice: number;
  shelfDays: number;
  note: string;
  active: boolean;
  activeBomId: string | null;
  activeBomVersion: number | null;
}

// ======================================================================== kho theo lô
export const LOT_SOURCES = ['purchase', 'output', 'opening'] as const;
export type LotSource = (typeof LOT_SOURCES)[number];
export const LOT_SOURCE_LABELS: Record<LotSource, string> = { purchase: 'Nhập mua', output: 'Từ lệnh sản xuất', opening: 'Tồn đầu kỳ' };

/** Nhập kho một lô (mua về hoặc tồn đầu kỳ). */
export const ReceiptInput = z.object({
  clientKey: key,
  itemId: key,
  qtyMilli: milli.refine((n) => n > 0, 'Số lượng phải lớn hơn 0'),
  unitCost: money, // đồng / 1 đơn vị
  source: z.enum(['purchase', 'opening']).default('purchase'),
  supplier: str(120).default(''),
  supplierLot: str(60).default(''), // số lô của nhà cung cấp
  expiresAt: ms.nullable().default(null),
  note: str(200).default(''),
});
/** Hủy / phế liệu (trừ đi) hoặc kiểm kê (đặt lại theo số đếm) một lô — bắt buộc lý do. */
export const LotAdjustInput = z.object({
  clientKey: key,
  kind: z.enum(['scrap', 'count']),
  qtyMilli: milli, // scrap: số hủy; count: số đếm được
  reason: str(200).min(1, 'Nhập lý do'),
});
export const LotQuery = z.object({
  itemId: str(64).optional(),
  kind: z.enum(ITEM_KINDS).optional(),
  all: z.coerce.boolean().default(false), // cả lô đã hết
  q: str(60).optional(),
});
export interface LotDto {
  id: string;
  code: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  itemKind: ItemKind;
  unit: string;
  qtyInMilli: number;
  qtyLeftMilli: number;
  unitCost: number;
  source: LotSource;
  woId: string | null;
  woCode: string;
  supplier: string;
  supplierLot: string;
  receivedAt: number;
  expiresAt: number | null;
  expired: boolean;
  note: string;
}

export const MOVE_KINDS = ['in', 'issue', 'return', 'output', 'deliver', 'scrap', 'count'] as const;
export type MoveKind = (typeof MOVE_KINDS)[number];
export const MOVE_KIND_LABELS: Record<MoveKind, string> = {
  in: 'Nhập kho',
  issue: 'Cấp cho lệnh',
  return: 'Trả lại kho',
  output: 'Nhập thành phẩm',
  deliver: 'Giao khách',
  scrap: 'Hủy / phế liệu',
  count: 'Kiểm kê',
};
export const MoveQuery = z.object({
  itemId: str(64).optional(),
  kind: z.enum(MOVE_KINDS).optional(),
  from: day.optional(),
  to: day.optional(),
  limit: z.coerce.number().int().min(1).max(5000).default(300),
});
export interface MoveDto {
  id: string;
  itemId: string;
  itemName: string;
  unit: string;
  lotId: string;
  lotCode: string;
  kind: MoveKind;
  qtyMilli: number; // có dấu: + vào kho, − ra kho
  unitCost: number;
  amount: number; // có dấu
  refCode: string; // mã lệnh / phiếu giao / nhà cung cấp
  reason: string;
  user: string;
  createdAt: number;
}

// ======================================================================== công đoạn & máy
export const StageInput = z.object({
  code: str(20).min(1, 'Nhập mã'),
  name: str(80).min(1, 'Nhập tên công đoạn'),
  sort: z.coerce.number().int().min(0).max(999).default(0),
  laborRate: money.default(0), // đồng / giờ công
  isQc: z.boolean().default(false), // công đoạn kiểm tra chất lượng
  manualCapacityMin: z.coerce.number().int().min(0).max(100_000).default(0), // năng lực (phút / ngày) khi không có máy
  active: z.boolean().default(true),
});
export interface StageDto {
  id: string;
  code: string;
  name: string;
  sort: number;
  laborRate: number;
  isQc: boolean;
  manualCapacityMin: number;
  capacityMinPerDay: number; // tổng giờ máy hoạt động / ngày (phút), không có máy thì năng lực thủ công
  machineRate: number; // đơn giá giờ máy bình quân của công đoạn (đồng / giờ)
  machines: number;
  active: boolean;
}
export const MACHINE_STATUSES = ['active', 'maintenance', 'retired'] as const;
export type MachineStatus = (typeof MACHINE_STATUSES)[number];
export const MACHINE_STATUS_LABELS: Record<MachineStatus, string> = { active: 'Đang dùng', maintenance: 'Bảo trì', retired: 'Ngừng dùng' };
export const MachineInput = z.object({
  code: str(20).min(1, 'Nhập mã máy'),
  name: str(80).min(1, 'Nhập tên máy'),
  stageId: key,
  hoursPerDay: z.coerce.number().int().min(0).max(24).default(8), // năng lực: số giờ chạy / ngày
  ratePerHour: money.default(0), // chi phí giờ máy (điện, khấu hao): đồng / giờ
  status: z.enum(MACHINE_STATUSES).default('active'),
  note: str(200).default(''),
});
export interface MachineDto {
  id: string;
  code: string;
  name: string;
  stageId: string;
  stageName: string;
  hoursPerDay: number;
  ratePerHour: number;
  status: MachineStatus;
  note: string;
}

// ======================================================================== định mức BOM có phiên bản
export const BOM_STATUSES = ['draft', 'active', 'archived'] as const;
export type BomStatus = (typeof BOM_STATUSES)[number];
export const BOM_STATUS_LABELS: Record<BomStatus, string> = { draft: 'Bản nháp', active: 'Đang áp dụng', archived: 'Ngừng áp dụng' };
/** Định mức cho 1 đơn vị sản phẩm: vật tư / bán thành phẩm + tuyến công đoạn với thời gian chuẩn. */
export const BomInput = z.object({
  itemId: key,
  note: str(300).default(''),
  lines: z
    .array(z.object({ componentId: key, qtyMilli: milli.refine((n) => n > 0, 'Định mức phải lớn hơn 0') }))
    .max(80),
  ops: z
    .array(z.object({ stageId: key, stdSec: z.coerce.number().int().min(0).max(86_400) })) // giây / 1 sản phẩm
    .min(1, 'Chọn ít nhất một công đoạn')
    .max(30),
});
export interface BomLineDto {
  componentId: string;
  code: string;
  name: string;
  kind: ItemKind;
  unit: string;
  qtyMilli: number;
  unitCost: number; // giá định mức của thành phần
  cost: number; // cho 1 sản phẩm
}
export interface BomOpDto {
  seq: number;
  stageId: string;
  stageName: string;
  isQc: boolean;
  stdSec: number;
  laborCost: number; // cho 1 sản phẩm
  machineCost: number;
}
export interface BomDto {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  unit: string;
  version: number;
  status: BomStatus;
  note: string;
  lines: BomLineDto[];
  ops: BomOpDto[];
  materialStd: number; // / 1 sản phẩm
  laborStd: number;
  machineStd: number;
  stdUnitCost: number;
  createdBy: string;
  createdAt: number;
  activatedAt: number | null;
}

// ======================================================================== lệnh sản xuất
export const WO_STATUSES = ['planned', 'released', 'in_progress', 'closed', 'cancelled'] as const;
export type WoStatus = (typeof WO_STATUSES)[number];
export const WO_STATUS_LABELS: Record<WoStatus, string> = {
  planned: 'Kế hoạch',
  released: 'Đã phát lệnh',
  in_progress: 'Đang sản xuất',
  closed: 'Đã quyết toán',
  cancelled: 'Đã hủy',
};
export const CreateWoInput = z.object({
  clientKey: key,
  itemId: key,
  qty,
  planDay: day,
  dueAt: ms.nullable().default(null),
  soLineId: str(64).nullable().default(null),
  note: str(300).default(''),
});
export const WoEditInput = z.object({ qty, planDay: day, dueAt: ms.nullable().default(null), note: str(300).default(''), reason: str(200).min(1, 'Nhập lý do sửa') });
/** Phát lệnh: kiểm vật tư; thiếu thì chặn, trừ khi có quyền stock.override và ghi lý do. */
export const ReleaseWoInput = z.object({ clientKey: key, override: z.boolean().default(false), reason: str(200).default('') });
/** Cấp vật tư theo lô. Không ghi dòng = cấp nốt phần còn thiếu theo định mức, lấy lô cũ trước (FIFO). */
export const IssueInput = z.object({
  clientKey: key,
  lines: z.array(z.object({ itemId: key, qtyMilli: milli.refine((n) => n > 0, 'Số lượng phải lớn hơn 0'), lotId: str(64).nullable().default(null) })).max(80).default([]),
  reason: str(200).default(''), // bắt buộc khi cấp vượt định mức
});
/** Trả vật tư thừa về đúng lô đã cấp. */
export const ReturnInput = z.object({
  clientKey: key,
  lines: z.array(z.object({ lotId: key, qtyMilli: milli.refine((n) => n > 0, 'Số lượng phải lớn hơn 0') })).min(1).max(80),
  reason: str(200).default(''),
});
/** Ghi sản lượng ở một công đoạn: đạt / lỗi (phế) / làm lại, giờ máy, giờ công. */
export const OpReportInput = z.object({
  clientKey: key,
  opId: key,
  goodQty: qty0.default(0),
  scrapQty: qty0.default(0),
  reworkQty: qty0.default(0),
  machineId: str(64).nullable().default(null),
  machineMin: z.coerce.number().int().min(0).max(100_000).default(0),
  laborMin: z.coerce.number().int().min(0).max(100_000).default(0),
  reason: str(200).default(''), // bắt buộc khi có lỗi / làm lại
  note: str(200).default(''),
});
/** Nhập kho thành phẩm (hoặc bán thành phẩm) từ số đạt của công đoạn cuối. */
export const ReceiveInput = z.object({ clientKey: key, qty });
/** Quyết toán lệnh: chốt chi phí thực tế, cập nhật giá thành lô. */
export const CloseWoInput = z.object({ clientKey: key, reason: str(200).default('') });
export const CancelWoInput = z.object({ reason: str(200).min(1, 'Nhập lý do hủy') });
export const WoQuery = z.object({
  status: z.enum([...WO_STATUSES, 'open', 'all']).default('open'),
  from: day.optional(), // theo ngày kế hoạch
  to: day.optional(),
  q: str(60).optional(),
  soId: str(64).optional(),
  limit: z.coerce.number().int().min(1).max(2000).default(300),
});
export interface WoMaterialDto {
  itemId: string;
  code: string;
  name: string;
  kind: ItemKind;
  unit: string;
  perUnitMilli: number;
  requiredMilli: number;
  issuedMilli: number; // đã cấp − đã trả
  stockMilli: number;
  stdUnitCost: number;
  actualAmount: number; // giá trị thực đã cấp (theo giá lô)
  lots: { lotId: string; lotCode: string; qtyMilli: number }[]; // lô đang nằm ở lệnh (đã cấp − trả)
}
export interface WoOpDto {
  id: string;
  seq: number;
  stageId: string;
  stageName: string;
  isQc: boolean;
  stdSec: number;
  inputQty: number; // tổng số đưa vào (số đạt của công đoạn trước, công đoạn đầu = số lệnh)
  goodQty: number;
  scrapQty: number;
  reworkQty: number;
  waitingQty: number; // đang chờ / dở ở công đoạn
  machineMin: number;
  laborMin: number;
  laborCost: number;
  machineCost: number;
  done: boolean;
}
export interface WoCostDto {
  materialStd: number; // định mức × số đạt đã nhập kho (hoặc số lệnh nếu chưa nhập)
  laborStd: number;
  machineStd: number;
  std: number;
  materialActual: number;
  laborActual: number;
  machineActual: number;
  actual: number;
  unitStd: number;
  unitActual: number; // thực tế / số đã nhập kho
  variance: number; // actual − std
  wipValue: number; // chi phí còn nằm ở dở dang = thực tế − giá trị đã nhập kho theo định mức
}
export interface WoReportRowDto {
  id: string;
  opId: string;
  stageName: string;
  machineName: string;
  goodQty: number;
  scrapQty: number;
  reworkQty: number;
  machineMin: number;
  laborMin: number;
  laborCost: number;
  machineCost: number;
  reason: string;
  note: string;
  user: string;
  createdAt: number;
}
export interface WoEventDto {
  kind: string;
  detail: string;
  amount: number;
  reason: string;
  user: string;
  createdAt: number;
}
export interface WoDto {
  id: string;
  code: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  itemKind: ItemKind;
  unit: string;
  bomId: string;
  bomVersion: number;
  qty: number;
  status: WoStatus;
  planDay: string;
  dueAt: number | null;
  late: boolean;
  soId: string | null;
  soCode: string;
  customerName: string;
  soLineId: string | null;
  note: string;
  receivedQty: number;
  goodQty: number; // số đạt ở công đoạn cuối
  scrapQty: number;
  reworkQty: number;
  wipQty: number; // còn dở dang trên tuyến
  progress: number; // 0..100 theo số đã nhập kho
  materials: WoMaterialDto[];
  ops: WoOpDto[];
  cost: WoCostDto;
  lots: { id: string; code: string; qtyMilli: number }[];
  releasedAt: number | null;
  startedAt: number | null;
  closedAt: number | null;
  cancelReason: string;
  closeNote: string;
  createdBy: string;
  createdAt: number;
}
export interface WoRowDto {
  id: string;
  code: string;
  itemName: string;
  unit: string;
  qty: number;
  receivedQty: number;
  scrapQty: number;
  status: WoStatus;
  planDay: string;
  dueAt: number | null;
  late: boolean;
  soCode: string;
  customerName: string;
  currentStage: string; // công đoạn đang có hàng chờ
  progress: number;
}
export interface WoDetailDto {
  wo: WoDto;
  reports: WoReportRowDto[];
  events: WoEventDto[];
}

/** Kế hoạch: nhu cầu vật tư của các lệnh chưa cấp đủ so với tồn, tải công đoạn so với năng lực. */
export interface PlanDto {
  materials: { itemId: string; code: string; name: string; kind: ItemKind; unit: string; needMilli: number; stockMilli: number; shortMilli: number; orders: string[] }[];
  stages: { stageId: string; name: string; loadMin: number; capacityMinPerDay: number; days: number | null }[];
  orders: WoRowDto[];
  missingBoms: { itemId: string; name: string; soCode: string }[]; // thành phẩm trên đơn chưa có BOM đang áp dụng
}

// ======================================================================== đơn hàng & giao hàng
export const SO_STATUSES = ['new', 'confirmed', 'delivered', 'cancelled'] as const;
export type SoStatus = (typeof SO_STATUSES)[number];
export const SO_STATUS_LABELS: Record<SoStatus, string> = { new: 'Mới', confirmed: 'Đã xác nhận', delivered: 'Đã giao đủ', cancelled: 'Đã hủy' };
export const SoLineInput = z.object({
  id: str(64).optional(), // dòng đã có (khi sửa)
  itemId: key,
  qty,
  unitPrice: money.optional(), // trống = giá bán của sản phẩm; khác giá bán cần quyền order.price
});
export const SoInput = z.object({
  clientKey: key,
  customerName: str(120).min(1, 'Nhập tên khách'),
  customerPhone: str(30).default(''),
  address: str(300).default(''),
  dueAt: ms.refine((n) => n > 0, 'Chọn ngày giao'),
  discount: money.default(0),
  discountReason: str(200).default(''),
  note: str(500).default(''),
  lines: z.array(SoLineInput).min(1, 'Chưa chọn sản phẩm').max(60),
});
export const SoEditInput = SoInput.omit({ clientKey: true }).extend({ reason: str(200).min(1, 'Nhập lý do sửa') });
export const SoPaymentInput = z.object({
  clientKey: key,
  kind: z.enum(['payment', 'refund']).default('payment'),
  method: z.enum(PAY_METHODS),
  amount: money.refine((n) => n > 0, 'Số tiền phải lớn hơn 0'),
  ref: str(80).default(''),
  reason: str(200).default(''), // bắt buộc khi hoàn
});
export const DeliverInput = z.object({
  clientKey: key,
  lines: z.array(z.object({ lineId: key, qty })).min(1, 'Chưa chọn hàng giao').max(60),
  receiver: str(120).default(''),
  note: str(200).default(''),
});
export const SoCancelInput = z.object({ reason: str(200).min(1, 'Nhập lý do hủy') });
export const SoQuery = z.object({
  status: z.enum([...SO_STATUSES, 'open', 'late', 'debt', 'all']).default('open'),
  from: day.optional(), // theo ngày giao hẹn
  to: day.optional(),
  q: str(60).optional(),
  limit: z.coerce.number().int().min(1).max(2000).default(300),
});
export interface SoLineDto {
  id: string;
  itemId: string;
  code: string;
  name: string;
  unit: string;
  qty: number;
  unitPrice: number;
  amount: number;
  deliveredQty: number;
  stockMilli: number; // tồn kho thành phẩm hiện có
  plannedQty: number; // số còn phải làm trên các lệnh chưa quyết toán (đặt − đã nhập kho)
  producedQty: number; // đã nhập kho từ các lệnh của dòng
  hasBom: boolean;
}
export interface SoPaymentDto {
  id: string;
  kind: 'payment' | 'refund';
  method: string;
  amount: number;
  ref: string;
  reason: string;
  user: string;
  createdAt: number;
}
export interface DeliveryDto {
  id: string;
  code: string;
  soId: string;
  soCode: string;
  customerName: string;
  customerPhone: string;
  address: string;
  receiver: string;
  note: string;
  amount: number; // giá trị hàng theo giá bán
  cogs: number; // giá vốn theo lô
  lines: { name: string; unit: string; qty: number; unitPrice: number; lots: { code: string; qtyMilli: number }[] }[];
  user: string;
  createdAt: number;
}
export interface SoEventDto {
  action: string;
  reason: string;
  detail: string;
  user: string;
  createdAt: number;
}
export interface SoDto {
  id: string;
  code: string;
  status: SoStatus;
  customerName: string;
  customerPhone: string;
  address: string;
  dueAt: number;
  late: boolean;
  note: string;
  lines: SoLineDto[];
  subtotal: number;
  discount: number;
  discountReason: string;
  total: number;
  paid: number; // đã thu − đã hoàn
  due: number; // còn phải thu (công nợ)
  deliveredValue: number;
  cogs: number;
  workOrders: WoRowDto[];
  payments: SoPaymentDto[];
  deliveries: DeliveryDto[];
  events: SoEventDto[];
  createdBy: string;
  createdAt: number;
  confirmedAt: number | null;
  deliveredAt: number | null;
  cancelReason: string;
}
export interface SoRowDto {
  id: string;
  code: string;
  status: SoStatus;
  customerName: string;
  customerPhone: string;
  dueAt: number;
  late: boolean;
  summary: string;
  total: number;
  paid: number;
  due: number;
  deliveredPct: number;
}

// ======================================================================== truy xuất lô
export interface TraceNodeDto {
  lotId: string;
  lotCode: string;
  itemName: string;
  itemKind: ItemKind;
  unit: string;
  qtyMilli: number; // số lượng liên quan ở bước này (số cấp / số giao), gốc = số nhập lô
  qtyInMilli: number;
  qtyLeftMilli: number;
  source: LotSource;
  supplier: string;
  supplierLot: string;
  receivedAt: number;
  madeFrom: { woId: string; woCode: string; inputs: TraceNodeDto[] } | null; // truy ngược
  usedIn: { woId: string; woCode: string; itemName: string; qtyMilli: number; outputs: TraceNodeDto[] }[]; // truy xuôi
  deliveries: { deliveryId: string; deliveryCode: string; soCode: string; customerName: string; qtyMilli: number; at: number }[];
}
export interface TraceDto {
  query: string;
  roots: TraceNodeDto[];
}

// ======================================================================== báo cáo
export interface WorkshopReportDto {
  from: string;
  to: string;
  progress: { planned: number; released: number; inProgress: number; closed: number; cancelled: number; late: number };
  lateOrders: { id: string; code: string; itemName: string; dueAt: number; receivedQty: number; qty: number }[];
  stages: { name: string; goodQty: number; scrapQty: number; reworkQty: number; laborMin: number; machineMin: number; perHour: number; defectRate: number }[];
  machines: { name: string; stageName: string; machineMin: number; capacityMin: number; utilization: number }[];
  items: { name: string; unit: string; goodQty: number; scrapQty: number; reworkQty: number; defectRate: number }[];
  costs: { id: string; code: string; itemName: string; qty: number; receivedQty: number; std: number; actual: number; variance: number; unitStd: number; unitActual: number }[];
  costTotals: { std: number; actual: number; variance: number };
  wip: { id: string; code: string; itemName: string; wipQty: number; value: number }[];
  wipValue: number;
  sales: { deliveries: number; revenue: number; cogs: number; profit: number; discount: number; payments: number; refunds: number; debt: number };
  scrapValue: number; // giá trị hủy / phế liệu vật tư theo lô trong kỳ
}
export interface WorkshopTodayDto {
  woOpen: number;
  woLate: number;
  soOpen: number;
  soDueSoon: number; // giao trong 2 ngày tới
  lowItems: number;
  wipValue: number;
  defectRate7d: number;
  nextDue: { id: string; code: string; customerName: string; dueAt: number; deliveredPct: number }[];
  activeOps: { woId: string; woCode: string; itemName: string; stageName: string; waitingQty: number }[];
}

// ======================================================================== nhãn diễn biến đơn / lệnh
export const SO_EVENT_LABELS: Record<string, string> = {
  create: 'Lập đơn',
  edit: 'Sửa đơn',
  confirm: 'Xác nhận đơn',
  plan: 'Lập lệnh sản xuất',
  deliver: 'Giao hàng',
  cancel: 'Hủy đơn',
};
export const WO_EVENT_LABELS: Record<string, string> = {
  create: 'Lập lệnh',
  edit: 'Sửa lệnh',
  release: 'Phát lệnh',
  issue: 'Cấp vật tư',
  return: 'Trả vật tư',
  receive: 'Nhập thành phẩm',
  close: 'Quyết toán',
  cancel: 'Hủy lệnh',
};
