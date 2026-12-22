// SPDX-License-Identifier: GPL-3.0-or-later
// Lệnh sản xuất: danh sách theo trạng thái / ngày kế hoạch, lập lệnh mới theo định mức đang áp dụng.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import type { ItemDto, WoDto, WoRowDto } from '@workshop/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDate, fmtDateTime, fmtNum, fromLocalInput, todayIso } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Tabs, Textarea } from '../components/ui.tsx';
import { LateBadge, Progress, Table, Td, WoBadge } from '../components/ws.tsx';

const FILTERS = ['open', 'planned', 'released', 'in_progress', 'closed', 'cancelled', 'all'] as const;
const FILTER_LABELS: Record<(typeof FILTERS)[number], string> = {
  open: 'Đang chạy',
  planned: 'Kế hoạch',
  released: 'Đã phát lệnh',
  in_progress: 'Đang sản xuất',
  closed: 'Đã quyết toán',
  cancelled: 'Đã hủy',
  all: 'Tất cả',
};

export default function WorkOrders() {
  const can = useApp((s) => s.can);
  const nav = useNavigate();
  const [status, setStatus] = useState<(typeof FILTERS)[number]>('open');
  const [q, setQ] = useState('');
  const [form, setForm] = useState(false);
  const qs = new URLSearchParams({ status, ...(q.trim() ? { q: q.trim() } : {}) }).toString();
  const list = useQuery({ queryKey: ['work-orders', qs], queryFn: () => api.get<WoRowDto[]>(`/work-orders?${qs}`) });
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Lệnh sản xuất')}
        subtitle={t('Phát lệnh → cấp vật tư theo lô → ghi sản lượng từng công đoạn → nhập kho → quyết toán giá thành')}
        actions={
          can('production.plan') && (
            <Button onClick={() => setForm(true)} data-tour="wo-new">
              <Plus size={16} /> {t('Lệnh mới')}
            </Button>
          )
        }
      />
      <div data-tour="wo-filter">
        <Tabs value={status} onChange={setStatus} items={FILTERS.map((f) => ({ id: f, label: t(FILTER_LABELS[f]) }))} />
        <div className="relative max-w-sm">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder={t('Mã lệnh, sản phẩm, mã đơn')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {list.isLoading ? (
        <Loading />
      ) : !list.data?.length ? (
        <Empty title={t('Không có lệnh nào')} />
      ) : (
        <Card flush tour="wo-list">
          <Table head={[t('Lệnh'), t('Sản phẩm'), t('Ngày kế hoạch'), t('Hạn'), t('Đơn hàng'), t('Công đoạn đang chờ'), t('Tiến độ'), t('Trạng thái')]}>
            {list.data.map((r) => (
              <tr key={r.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/work-orders/${r.id}`)}>
                <Td className="font-medium text-brand-700">
                  <Link to={`/work-orders/${r.id}`}>{r.code}</Link>
                </Td>
                <Td>
                  {r.itemName}
                  <div className="text-xs text-slate-500">
                    {fmtNum(r.receivedQty)} / {fmtNum(r.qty)} {r.unit}
                    {r.scrapQty > 0 && <span className="text-red-600"> · {t('lỗi {n}', { n: fmtNum(r.scrapQty) })}</span>}
                  </div>
                </Td>
                <Td className="whitespace-nowrap">{fmtDate(r.planDay)}</Td>
                <Td className="whitespace-nowrap">
                  {r.dueAt ? fmtDateTime(r.dueAt) : '—'} {r.late && <LateBadge />}
                </Td>
                <Td>{r.soCode ? `${r.soCode} · ${r.customerName}` : '—'}</Td>
                <Td>{r.currentStage || '—'}</Td>
                <Td className="w-28">
                  <Progress v={r.progress} />
                </Td>
                <Td>
                  <WoBadge s={r.status} />
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {form && <WoForm onClose={() => setForm(false)} onSaved={(w) => nav(`/work-orders/${w.id}`)} />}
    </div>
  );
}

/** Lập lệnh sản xuất cho bán thành phẩm / thành phẩm có định mức đang áp dụng; sửa lệnh (kế hoạch) cần lý do. */
export function WoForm({ wo, onClose, onSaved }: { wo?: WoDto; onClose: () => void; onSaved: (w: WoDto) => void }) {
  const qc = useQueryClient();
  const items = useQuery({ queryKey: ['items', 'made'], queryFn: () => api.get<ItemDto[]>('/items'), enabled: !wo });
  const made = (items.data ?? []).filter((i) => i.kind !== 'material' && i.active && i.activeBomId);
  const [key] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ itemId: wo?.itemId ?? '', qty: wo?.qty ?? 10, planDay: wo?.planDay ?? todayIso(), dueAt: '', note: wo?.note ?? '', reason: '' });
  const itemId = f.itemId || made[0]?.id || '';
  const save = async () => {
    setBusy(true);
    try {
      const body = { qty: f.qty, planDay: f.planDay, dueAt: f.dueAt ? fromLocalInput(f.dueAt) : (wo?.dueAt ?? null), note: f.note };
      const r = wo ? await api.put<WoDto>(`/work-orders/${wo.id}`, { ...body, reason: f.reason }) : await api.post<WoDto>('/work-orders', { ...body, clientKey: key, itemId });
      await qc.invalidateQueries({ queryKey: ['work-orders'] });
      await qc.invalidateQueries({ queryKey: ['work-order'] });
      toast(wo ? t('Đã lưu') : t('Đã lập lệnh {c}', { c: r.code }));
      onSaved(r);
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={wo ? t('Sửa lệnh {c}', { c: wo.code }) : t('Lệnh sản xuất mới')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={busy} disabled={(!wo && !itemId) || (!!wo && !f.reason.trim())} onClick={() => void save()}>
            {t('Lưu lệnh')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {!wo && (
          <Field label={t('Sản phẩm')} className="sm:col-span-2" hint={items.data && !made.length ? t('Chưa có sản phẩm nào có định mức đang áp dụng') : undefined}>
            <Select value={itemId} onChange={(e) => setF({ ...f, itemId: e.target.value })}>
              {made.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.code} · {it.name} · BOM v{it.activeBomVersion}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={t('Số lượng')}>
          <Input type="number" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: Math.max(1, Math.round(Number(e.target.value) || 1)) })} />
        </Field>
        <Field label={t('Ngày kế hoạch')}>
          <Input type="date" value={f.planDay} onChange={(e) => setF({ ...f, planDay: e.target.value })} />
        </Field>
        <Field label={t('Hạn hoàn thành')}>
          <Input type="datetime-local" value={f.dueAt} onChange={(e) => setF({ ...f, dueAt: e.target.value })} />
        </Field>
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        {wo && (
          <Field label={t('Lý do sửa')} className="sm:col-span-2">
            <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
          </Field>
        )}
      </div>
    </Modal>
  );
}
