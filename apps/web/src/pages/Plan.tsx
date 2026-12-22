// SPDX-License-Identifier: GPL-3.0-or-later
// Kế hoạch sản xuất: vật tư còn cần cho các lệnh chưa cấp đủ so với tồn kho (thiếu bao nhiêu),
// tải từng công đoạn so với năng lực / ngày, sản phẩm trên đơn chưa có định mức.
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { PlanDto } from '@workshop/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtMilli, fmtNum } from '../lib/format.ts';
import { Card, Empty, Loading, PageHeader } from '../components/ui.tsx';
import { KindBadge, Progress, Table, Td, WoBadge } from '../components/ws.tsx';

export default function Plan() {
  const q = useQuery({ queryKey: ['plan'], queryFn: () => api.get<PlanDto>('/plan') });
  const p = q.data;
  return (
    <div className="space-y-4">
      <PageHeader title={t('Kế hoạch & năng lực')} subtitle={t('Nhu cầu vật tư của các lệnh chưa cấp đủ và tải công đoạn so với năng lực máy, nhân công')} />
      {!p ? (
        <Loading />
      ) : (
        <>
          {p.missingBoms.length > 0 && (
            <Card title={t('Sản phẩm trên đơn chưa có định mức')}>
              <ul className="text-sm">
                {p.missingBoms.map((m) => (
                  <li key={m.itemId + m.soCode}>
                    <Link to="/boms" className="text-brand-700 hover:underline">
                      {m.name}
                    </Link>{' '}
                    · {m.soCode}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title={t('Vật tư cần cho lệnh đang mở')} flush tour="plan-materials">
            {p.materials.length === 0 ? (
              <Empty title={t('Không có nhu cầu vật tư')} />
            ) : (
              <Table head={[t('Vật tư'), t('Loại'), t('Còn cần'), t('Tồn kho'), t('Thiếu'), t('Lệnh')]} right={[2, 3, 4]}>
                {p.materials.map((m) => (
                  <tr key={m.itemId}>
                    <Td>
                      {m.code} · {m.name}
                    </Td>
                    <Td>
                      <KindBadge k={m.kind} />
                    </Td>
                    <Td r>
                      {fmtMilli(m.needMilli)} <span className="text-slate-400">{m.unit}</span>
                    </Td>
                    <Td r>{fmtMilli(m.stockMilli)}</Td>
                    <Td r className={m.shortMilli > 0 ? 'font-semibold text-red-600' : 'text-emerald-700'}>
                      {m.shortMilli > 0 ? fmtMilli(m.shortMilli) : t('Đủ')}
                    </Td>
                    <Td className="text-xs text-slate-500">{m.orders.join(', ')}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <Card title={t('Tải công đoạn')} flush tour="plan-capacity">
            <Table head={[t('Công đoạn'), t('Việc còn lại (phút)'), t('Năng lực / ngày (phút)'), t('Số ngày cần'), '']} right={[1, 2, 3]}>
              {p.stages.map((s) => (
                <tr key={s.stageId}>
                  <Td>{s.name}</Td>
                  <Td r>{fmtNum(s.loadMin)}</Td>
                  <Td r>{fmtNum(s.capacityMinPerDay)}</Td>
                  <Td r className={s.days === null ? 'text-red-600' : s.days > 1 ? 'text-amber-700' : ''}>{s.days === null ? t('Chưa khai năng lực') : fmtNum(s.days)}</Td>
                  <Td className="w-40">
                    <Progress v={s.capacityMinPerDay ? (s.loadMin / s.capacityMinPerDay) * 100 : s.loadMin ? 100 : 0} />
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title={t('Lệnh đang mở')} flush>
            {p.orders.length === 0 ? (
              <Empty title={t('Không có lệnh nào')} />
            ) : (
              <Table head={[t('Lệnh'), t('Sản phẩm'), t('Số lượng'), t('Công đoạn đang chờ'), t('Trạng thái')]} right={[2]}>
                {p.orders.map((w) => (
                  <tr key={w.id}>
                    <Td className="font-medium text-brand-700">
                      <Link to={`/work-orders/${w.id}`}>{w.code}</Link>
                    </Td>
                    <Td>{w.itemName}</Td>
                    <Td r>
                      {fmtNum(w.receivedQty)} / {fmtNum(w.qty)}
                    </Td>
                    <Td>{w.currentStage || '—'}</Td>
                    <Td>
                      <WoBadge s={w.status} />
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
