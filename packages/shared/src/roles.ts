// SPDX-License-Identifier: GPL-3.0-or-later
// Vai trò và quyền trong xưởng sản xuất (docs/02-dac-ta.md mục C).

export type SystemRole = 'owner' | 'manager' | 'planner' | 'storekeeper' | 'worker' | 'qc' | 'sales';
export const SYSTEM_ROLES: SystemRole[] = ['owner', 'manager', 'planner', 'storekeeper', 'worker', 'qc', 'sales'];

export const ROLE_LABELS: Record<SystemRole, string> = {
  owner: 'Chủ xưởng',
  manager: 'Quản lý',
  planner: 'Kế hoạch sản xuất',
  storekeeper: 'Thủ kho',
  worker: 'Tổ trưởng / công nhân',
  qc: 'Kiểm tra chất lượng',
  sales: 'Kinh doanh / thu ngân',
};

/** Quyền trong xưởng. Giao diện ẩn/hiện theo quyền; máy chủ luôn kiểm lại. */
export type Permission =
  | 'catalog.manage' // vật tư, sản phẩm, công đoạn, máy
  | 'bom.manage' // định mức (BOM) và phiên bản
  | 'order.view' // xem đơn hàng
  | 'order.create' // nhận đơn hàng
  | 'order.edit' // sửa đơn (có lý do)
  | 'order.cancel' // hủy đơn
  | 'order.price' // đổi đơn giá, giảm giá
  | 'order.deliver' // giao hàng cho khách
  | 'payment.process' // thu tiền đơn hàng
  | 'payment.refund' // hoàn tiền
  | 'production.view' // xem kế hoạch, lệnh sản xuất
  | 'production.plan' // lập, phát, hủy, quyết toán lệnh
  | 'production.report' // ghi sản lượng, giờ máy, giờ công ở công đoạn
  | 'qc.check' // ghi kết quả ở công đoạn kiểm tra chất lượng
  | 'stock.manage' // nhập kho theo lô, hủy, kiểm kê
  | 'stock.issue' // cấp vật tư cho lệnh, nhận trả, nhập thành phẩm
  | 'stock.override' // phát lệnh khi thiếu vật tư
  | 'cost.view' // giá thành, quyết toán chi phí
  | 'report.view' // báo cáo, tổng quan
  | 'settings.manage' // cài đặt xưởng
  | 'users.manage' // tài khoản đăng nhập
  | 'shift.manage' // mở / đóng ca thu tiền, đối soát
  | 'audit.view'; // nhật ký sửa / hủy / giảm giá / hoàn tiền

const ALL: Permission[] = [
  'catalog.manage',
  'bom.manage',
  'order.view',
  'order.create',
  'order.edit',
  'order.cancel',
  'order.price',
  'order.deliver',
  'payment.process',
  'payment.refund',
  'production.view',
  'production.plan',
  'production.report',
  'qc.check',
  'stock.manage',
  'stock.issue',
  'stock.override',
  'cost.view',
  'report.view',
  'settings.manage',
  'users.manage',
  'shift.manage',
  'audit.view',
];

const MATRIX: Record<SystemRole, Permission[]> = {
  owner: ALL,
  manager: ALL.filter((p) => p !== 'settings.manage' && p !== 'users.manage'),
  planner: ['order.view', 'production.view', 'production.plan', 'bom.manage', 'cost.view'],
  storekeeper: ['order.view', 'order.deliver', 'production.view', 'stock.manage', 'stock.issue'],
  worker: ['production.view', 'production.report'],
  qc: ['production.view', 'production.report', 'qc.check'],
  sales: ['order.view', 'order.create', 'order.edit', 'order.cancel', 'order.deliver', 'payment.process', 'shift.manage', 'production.view'],
};

export function roleCan(role: SystemRole, p: Permission): boolean {
  return MATRIX[role]?.includes(p) ?? false;
}

export function permissionsOf(role: SystemRole): Permission[] {
  return [...(MATRIX[role] ?? [])];
}

export const isOwner = (r: SystemRole) => r === 'owner';
