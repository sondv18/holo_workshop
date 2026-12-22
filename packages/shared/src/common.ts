// SPDX-License-Identifier: GPL-3.0-or-later
// Phần chung: phương thức thanh toán, ca thu tiền và đối soát, khoảng ngày báo cáo, nhật ký thao tác.
import { z } from 'zod';

const str = (max: number) => z.string().trim().max(max);
const money = z.coerce.number().int().min(0).max(100_000_000_000);

export const PAY_METHODS = ['cash', 'transfer', 'qr', 'card'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
export const PAY_METHOD_LABELS: Record<PayMethod, string> = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', qr: 'Quét QR', card: 'Thẻ' };

// ---------- ca thu tiền & đối soát
export const OpenShiftInput = z.object({ openingCash: money.default(0), note: str(200).default('') });
export const CloseShiftInput = z.object({ countedCash: money, note: str(300).default('') });
export interface ShiftSummaryDto {
  cashIn: number;
  cashRefund: number;
  transfer: number;
  qr: number;
  card: number;
  receipts: number; // số khoản thu trong ca
  refunds: number; // số khoản hoàn trong ca
  deliveries: number; // số phiếu giao hàng trong ca
  expectedCash: number;
}
export interface ShiftDto {
  id: string;
  code: string;
  status: 'open' | 'closed';
  openingCash: number;
  countedCash: number | null;
  expectedCash: number | null;
  diff: number | null;
  note: string;
  openedBy: string;
  openedAt: number;
  closedBy: string | null;
  closedAt: number | null;
  summary: ShiftSummaryDto;
}

export const RangeQuery = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

export const AuditQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  kind: z.enum(['all', 'cancel', 'discount', 'payment', 'refund', 'edit', 'stock', 'production']).default('all'),
  limit: z.coerce.number().int().min(1).max(5000).default(500),
});
export interface AuditRowDto {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  user: string;
  reason: string;
  detail: string;
  createdAt: number;
}

/** Tên thao tác trong nhật ký (cả màn hình và file Excel). */
export const AUDIT_LABELS: Record<string, string> = {
  'so.cancel': 'Hủy đơn hàng',
  'wo.cancel': 'Hủy lệnh sản xuất',
  'so.discount': 'Giảm giá đơn hàng',
  'so.payment': 'Thu tiền đơn hàng',
  'so.deliver': 'Giao hàng',
  'so.refund': 'Hoàn tiền',
  'so.edit': 'Sửa đơn hàng',
  'wo.edit': 'Sửa lệnh sản xuất',
  'item.update': 'Sửa mặt hàng',
  'bom.activate': 'Áp dụng định mức',
  'bom.update': 'Sửa định mức nháp',
  'bom.delete': 'Xóa định mức nháp',
  'stock.in': 'Nhập kho',
  'stock.scrap': 'Hủy / phế liệu',
  'stock.count': 'Kiểm kê',
  'wo.over_issue': 'Cấp vượt định mức',
  'wo.release_short': 'Phát lệnh khi thiếu vật tư',
  'wo.create': 'Lập lệnh sản xuất',
  'wo.close': 'Quyết toán lệnh',
  'wo.scrap': 'Báo lỗi / làm lại',
  'qc.fail': 'Kiểm tra không đạt',
};
export const AUDIT_KIND_LABELS: Record<z.infer<typeof AuditQuery>['kind'], string> = {
  all: 'Tất cả',
  cancel: 'Hủy đơn / hủy lệnh',
  discount: 'Giảm giá',
  payment: 'Thu tiền / giao hàng',
  refund: 'Hoàn tiền',
  edit: 'Sửa đơn, lệnh, định mức',
  stock: 'Kho',
  production: 'Sản xuất',
};
