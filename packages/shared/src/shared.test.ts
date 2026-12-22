// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { countWords, normalizeSearch, permissionsOf, roleCan, translate } from './index.ts';

describe('shared', () => {
  it('chuẩn hóa tìm kiếm và đếm chữ tiếng Việt', () => {
    expect(normalizeSearch('  Đường  Phố Hà Nội ')).toBe('duong pho ha noi');
    expect(countWords('Cắt phôi, lắp ráp ghế')).toBe(5);
  });

  it('quyền theo vai trò (đặc tả mục Phân quyền)', () => {
    expect(roleCan('owner', 'settings.manage')).toBe(true);
    expect(roleCan('manager', 'stock.override')).toBe(true);
    expect(roleCan('manager', 'settings.manage')).toBe(false);
    expect(roleCan('worker', 'production.report')).toBe(true);
    expect(roleCan('worker', 'qc.check')).toBe(false);
    expect(roleCan('qc', 'qc.check')).toBe(true);
    expect(roleCan('storekeeper', 'stock.issue')).toBe(true);
    expect(roleCan('storekeeper', 'stock.override')).toBe(false);
    expect(roleCan('sales', 'payment.process')).toBe(true);
    expect(roleCan('sales', 'cost.view')).toBe(false);
    expect(roleCan('planner', 'payment.process')).toBe(false);
    expect(permissionsOf('worker')).toEqual(['production.view', 'production.report']);
  });

  it('dịch câu có tham số', () => {
    expect(translate('vi', 'Xin chào {name}', { name: 'An' })).toBe('Xin chào An');
  });
});
