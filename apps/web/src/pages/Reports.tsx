// SPDX-License-Identifier: GPL-3.0-or-later
// Báo cáo xưởng theo kỳ: tiến độ lệnh, năng suất & tỷ lệ lỗi theo công đoạn / sản phẩm, hiệu suất máy,
// giá thành thực tế so định mức, dở dang, giao hàng – doanh thu – giá vốn – lãi gộp – công nợ. Xuất Excel.
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import type { WorkshopReportDto } from '@workshop/shared';
import { api, download, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtNum, fmtVnd, todayIso } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { Button, Card, Empty, Field, Input, Loading, PageHeader } from '../components/ui.tsx';
import { Stat, Table, Td } from '../components/ws.tsx';

const monthStart = () => `${todayIso().slice(0, 8)}01`;

export default function Reports() {
  const [f, setF] = useState({ from: monthStart(), to: todayIso() });
  const qs = new URLSearchParams(f).toString();
  const q = useQuery({ queryKey: ['reports', qs], queryFn: () => api.get<WorkshopReportDto>(`/reports?${qs}`) });
  const r = q.data;
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Báo cáo')}
        actions={
          <Button size="sm" variant="outline" onClick={() => download(`/reports/export?${qs}`, `bao-cao-xuong_${f.from}_${f.to}.xlsx`).catch((e) => toast(errMsg(e), 'error'))} data-tour="reports-export">
            <Download size={16} /> {t('Xuất Excel')}
          </Button>
        }
      />
      <Card>
        <div className="grid max-w-md grid-cols-2 gap-2">
          <Field label={t('Từ ngày')}>
            <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
          </Field>
          <Field label={t('Đến ngày')}>
            <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
          </Field>
        </div>
      </Card>
      {!r ? (
        <Loading />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-tour="reports-stats">
            <Stat label={t('Doanh thu giao hàng')} value={fmtVnd(r.sales.revenue)} hint={t('{n} phiếu giao', { n: r.sales.deliveries })} />
            <Stat label={t('Lãi gộp')} value={fmtVnd(r.sales.profit)} tone={r.sales.profit < 0 ? 'text-red-600' : 'text-emerald-600'} hint={`${t('Giá vốn')} ${fmtVnd(r.sales.cogs)}`} />
            <Stat label={t('Chênh lệch giá thành')} value={fmtVnd(r.costTotals.variance)} tone={r.costTotals.variance > 0 ? 'text-red-600' : 'text-emerald-600'} hint={`${t('Thực tế')} ${fmtVnd(r.costTotals.actual)} · ${t('Định mức')} ${fmtVnd(r.costTotals.std)}`} />
            <Stat label={t('Công nợ khách hàng')} value={fmtVnd(r.sales.debt)} tone={r.sales.debt ? 'text-amber-600' : undefined} hint={`${t('Dở dang')} ${fmtVnd(r.wipValue)}`} />
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Card title={t('Tiến độ lệnh sản xuất')}>
              <div className="grid grid-cols-3 gap-2 text-center text-sm">
                {(
                  [
                    ['Kế hoạch', r.progress.planned],
                    ['Đã phát lệnh', r.progress.released],
                    ['Đang sản xuất', r.progress.inProgress],
                    ['Đã quyết toán', r.progress.closed],
                    ['Đã hủy', r.progress.cancelled],
                    ['Trễ hạn', r.progress.late],
                  ] as const
                ).map(([l, v]) => (
                  <div key={l} className="rounded-lg bg-slate-50 p-2">
                    <div className="text-xs text-slate-500">{t(l)}</div>
                    <div className={['text-lg font-bold tabular-nums', l === 'Trễ hạn' && v ? 'text-red-600' : ''].join(' ')}>{fmtNum(v)}</div>
                  </div>
                ))}
              </div>
              {r.lateOrders.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm">
                  {r.lateOrders.map((w) => (
                    <li key={w.id}>
                      <Link to={`/work-orders/${w.id}`} className="text-red-600 hover:underline">
                        {w.code}
                      </Link>{' '}
                      · {w.itemName} · {fmtNum(w.receivedQty)}/{fmtNum(w.qty)} · {t('hạn')} {fmtDateTime(w.dueAt)}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title={t('Năng suất & lỗi theo công đoạn')} flush>
              {!r.stages.length ? (
                <Empty title={t('Chưa có sản lượng trong kỳ')} />
              ) : (
                <Table head={[t('Công đoạn'), t('Đạt'), t('Lỗi'), t('Làm lại'), t('Tỷ lệ lỗi'), t('Sản phẩm / giờ công')]} right={[1, 2, 3, 4, 5]}>
                  {r.stages.map((s) => (
                    <tr key={s.name}>
                      <Td>{s.name}</Td>
                      <Td r>{fmtNum(s.goodQty)}</Td>
                      <Td r>{fmtNum(s.scrapQty)}</Td>
                      <Td r>{fmtNum(s.reworkQty)}</Td>
                      <Td r className={s.defectRate > 5 ? 'text-red-600' : ''}>{fmtNum(s.defectRate)}%</Td>
                      <Td r>{fmtNum(s.perHour)}</Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
            <Card title={t('Sản phẩm')} flush>
              {!r.items.length ? (
                <Empty title={t('Chưa có sản lượng trong kỳ')} />
              ) : (
                <Table head={[t('Sản phẩm'), t('Đạt'), t('Lỗi'), t('Làm lại'), t('Tỷ lệ lỗi')]} right={[1, 2, 3, 4]}>
                  {r.items.map((s) => (
                    <tr key={s.name}>
                      <Td>{s.name}</Td>
                      <Td r>{fmtNum(s.goodQty)}</Td>
                      <Td r>{fmtNum(s.scrapQty)}</Td>
                      <Td r>{fmtNum(s.reworkQty)}</Td>
                      <Td r>{fmtNum(s.defectRate)}%</Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
            <Card title={t('Hiệu suất máy')} flush>
              {!r.machines.length ? (
                <Empty title={t('Chưa có máy')} />
              ) : (
                <Table head={[t('Máy'), t('Công đoạn'), t('Phút chạy'), t('Năng lực (phút)'), t('Hiệu suất')]} right={[2, 3, 4]}>
                  {r.machines.map((m) => (
                    <tr key={m.name}>
                      <Td>{m.name}</Td>
                      <Td>{m.stageName}</Td>
                      <Td r>{fmtNum(m.machineMin)}</Td>
                      <Td r>{fmtNum(m.capacityMin)}</Td>
                      <Td r>{fmtNum(m.utilization)}%</Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          </div>
          <Card title={t('Giá thành lệnh đã quyết toán')} flush tour="reports-cost">
            {!r.costs.length ? (
              <Empty title={t('Chưa có lệnh quyết toán trong kỳ')} />
            ) : (
              <Table head={[t('Lệnh'), t('Sản phẩm'), t('Nhập / lệnh'), t('Định mức / sp'), t('Thực tế / sp'), t('Tổng định mức'), t('Tổng thực tế'), t('Chênh lệch')]} right={[2, 3, 4, 5, 6, 7]}>
                {r.costs.map((c) => (
                  <tr key={c.id}>
                    <Td className="font-medium text-brand-700">
                      <Link to={`/work-orders/${c.id}`}>{c.code}</Link>
                    </Td>
                    <Td>{c.itemName}</Td>
                    <Td r>
                      {fmtNum(c.receivedQty)} / {fmtNum(c.qty)}
                    </Td>
                    <Td r>{fmtVnd(c.unitStd)}</Td>
                    <Td r>{fmtVnd(c.unitActual)}</Td>
                    <Td r>{fmtVnd(c.std)}</Td>
                    <Td r>{fmtVnd(c.actual)}</Td>
                    <Td r className={c.variance > 0 ? 'text-red-600' : 'text-emerald-700'}>{fmtVnd(c.variance)}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Card title={t('Dở dang hiện tại')} flush>
              {!r.wip.length ? (
                <Empty title={t('Không có dở dang')} />
              ) : (
                <Table head={[t('Lệnh'), t('Sản phẩm'), t('Số dở dang'), t('Giá trị')]} right={[2, 3]}>
                  {r.wip.map((w) => (
                    <tr key={w.id}>
                      <Td className="font-medium text-brand-700">
                        <Link to={`/work-orders/${w.id}`}>{w.code}</Link>
                      </Td>
                      <Td>{w.itemName}</Td>
                      <Td r>{fmtNum(w.wipQty)}</Td>
                      <Td r>{fmtVnd(w.value)}</Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
            <Card title={t('Bán hàng & thu tiền')}>
              <dl className="grid grid-cols-2 gap-y-1 text-sm">
                <dt className="text-slate-500">{t('Doanh thu giao hàng')}</dt>
                <dd className="text-right tabular-nums">{fmtVnd(r.sales.revenue)}</dd>
                <dt className="text-slate-500">{t('Giá vốn')}</dt>
                <dd className="text-right tabular-nums">{fmtVnd(r.sales.cogs)}</dd>
                <dt className="text-slate-500">{t('Lãi gộp')}</dt>
                <dd className="text-right font-semibold tabular-nums">{fmtVnd(r.sales.profit)}</dd>
                <dt className="text-slate-500">{t('Giảm giá')}</dt>
                <dd className="text-right tabular-nums">{fmtVnd(r.sales.discount)}</dd>
                <dt className="text-slate-500">{t('Đã thu · đã hoàn')}</dt>
                <dd className="text-right tabular-nums">
                  {fmtVnd(r.sales.payments)} · {fmtVnd(r.sales.refunds)}
                </dd>
                <dt className="text-slate-500">{t('Công nợ khách hàng')}</dt>
                <dd className="text-right tabular-nums">{fmtVnd(r.sales.debt)}</dd>
                <dt className="text-slate-500">{t('Hủy / phế liệu vật tư')}</dt>
                <dd className="text-right tabular-nums">{fmtVnd(r.scrapValue)}</dd>
              </dl>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
