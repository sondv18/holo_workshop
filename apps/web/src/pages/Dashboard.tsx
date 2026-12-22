// SPDX-License-Identifier: GPL-3.0-or-later
// Tổng quan xưởng: lệnh đang chạy / trễ, đơn sắp giao, vật tư dưới mức tối thiểu, giá trị dở dang,
// tỷ lệ lỗi 7 ngày; danh sách đơn sắp tới hạn và công đoạn đang có hàng chờ.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ROLE_LABELS, type ShopDto, type WorkshopTodayDto } from '@workshop/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtNum, fmtVnd } from '../lib/format.ts';
import { useApp } from '../lib/store.ts';
import { Card, Empty, Loading, PageHeader } from '../components/ui.tsx';
import { Progress, Stat } from '../components/ws.tsx';
import { OnboardingChecklist } from '../onboarding/index.ts';

export default function Dashboard() {
  const me = useApp((s) => s.me)!;
  const shop = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<WorkshopTodayDto>('/dashboard'), refetchInterval: 30_000 });
  const d = q.data;
  return (
    <div className="space-y-4">
      <PageHeader title={shop.data?.name ?? 'HOLO Workshop'} subtitle={`${me.fullName} · ${t(ROLE_LABELS[me.role])}`} />
      <OnboardingChecklist />
      {!d ? (
        <Loading />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-tour="dash-stats">
            <Stat label={t('Lệnh đang chạy · trễ hạn')} value={`${fmtNum(d.woOpen)} · ${fmtNum(d.woLate)}`} tone={d.woLate ? 'text-red-600' : undefined} />
            <Stat label={t('Đơn chưa giao · giao trong 2 ngày')} value={`${fmtNum(d.soOpen)} · ${fmtNum(d.soDueSoon)}`} tone={d.soDueSoon ? 'text-amber-600' : undefined} />
            <Stat label={t('Giá trị dở dang')} value={fmtVnd(d.wipValue)} />
            <Stat
              label={t('Tỷ lệ lỗi 7 ngày')}
              value={`${fmtNum(d.defectRate7d)}%`}
              tone={d.defectRate7d > 5 ? 'text-red-600' : 'text-emerald-600'}
              hint={
                d.lowItems ? (
                  <Link to="/items" className="text-red-600 hover:underline">
                    {t('{n} mặt hàng dưới mức tối thiểu', { n: d.lowItems })}
                  </Link>
                ) : undefined
              }
            />
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-2" data-tour="dash-lists">
            <Card
              title={t('Đơn sắp tới hạn giao')}
              actions={
                <Link to="/sales-orders" className="text-sm text-brand-700 hover:underline">
                  {t('Xem tất cả')}
                </Link>
              }
            >
              {d.nextDue.length === 0 ? (
                <Empty title={t('Không có đơn chờ giao')} />
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.nextDue.map((p) => (
                    <li key={p.id}>
                      <Link to={`/sales-orders/${p.id}`} className="flex items-center justify-between gap-3 rounded px-1 py-1 hover:bg-slate-50">
                        <span className="min-w-0 truncate">
                          <span className={p.dueAt < Date.now() ? 'text-red-600' : 'text-slate-500'}>{fmtDateTime(p.dueAt)}</span> · {p.code} · {p.customerName}
                        </span>
                        <span className="w-24 shrink-0">
                          <Progress v={p.deliveredPct} />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card
              title={t('Công đoạn đang có hàng chờ')}
              actions={
                <Link to="/work-orders" className="text-sm text-brand-700 hover:underline">
                  {t('Lệnh sản xuất')}
                </Link>
              }
            >
              {d.activeOps.length === 0 ? (
                <Empty title={t('Không có lệnh nào đang chạy')} />
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.activeOps.map((o) => (
                    <li key={`${o.woId}-${o.stageName}`}>
                      <Link to={`/work-orders/${o.woId}`} className="flex justify-between gap-3 rounded px-1 py-1 hover:bg-slate-50">
                        <span className="min-w-0 truncate">
                          {o.woCode} · {o.itemName}
                        </span>
                        <span className="shrink-0 text-slate-600">
                          {o.stageName}: <b className="tabular-nums">{fmtNum(o.waitingQty)}</b>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
