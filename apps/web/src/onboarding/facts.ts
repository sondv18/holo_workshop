// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ kiện cho checklist người mới, đọc từ API có sẵn của HOLO Workshop (chỉ GET, không sửa server).
// Mỗi dữ kiện đọc riêng: lỗi/thiếu quyền => undefined (coi như chưa biết, việc đó chưa đánh dấu).
import { apiGet } from './adapter.ts';
import type { Facts, Viewer } from './types.ts';

async function safe<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}

export async function loadFacts(v: Viewer): Promise<Facts> {
  const has = (p: string) => v.permissions.includes(p);
  const [shop, stages, items, sos, wos] = await Promise.all([
    safe(() => apiGet<{ phone?: string | null; address?: string | null }>('/shop')),
    has('production.view') ? safe(() => apiGet<unknown[]>('/stages')) : undefined,
    has('production.view') ? safe(() => apiGet<{ activeBomId: string | null }[]>('/items')) : undefined,
    has('order.view') ? safe(() => apiGet<unknown[]>('/sales-orders?status=all&limit=1')) : undefined,
    has('production.view') ? safe(() => apiGet<{ status: string }[]>('/work-orders?status=all&limit=50')) : undefined,
  ]);
  return {
    shopInfo: shop ? !!(shop.phone?.trim() || shop.address?.trim()) : undefined,
    hasStage: Array.isArray(stages) ? stages.length > 0 : undefined,
    hasBom: Array.isArray(items) ? items.some((i) => !!i.activeBomId) : undefined,
    hasSalesOrder: Array.isArray(sos) ? sos.length > 0 : undefined,
    hasWorkOrder: Array.isArray(wos) ? wos.some((w) => w.status !== 'planned' && w.status !== 'cancelled') : undefined,
  };
}
