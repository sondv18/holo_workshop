// SPDX-License-Identifier: GPL-3.0-or-later
// Đơn hàng: danh sách lọc theo trạng thái / trễ / còn nợ, tìm theo mã, tên khách, số điện thoại; lập và sửa đơn.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Trash2 } from 'lucide-react';
import type { ItemDto, SoDto, SoRowDto } from '@workshop/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtVnd, fromLocalInput, toLocalInput } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Tabs, Textarea } from '../components/ui.tsx';
import { LateBadge, Progress, SoBadge, Table, Td } from '../components/ws.tsx';

const FILTERS = ['open', 'late', 'debt', 'delivered', 'cancelled', 'all'] as const;
const FILTER_LABELS: Record<(typeof FILTERS)[number], string> = {
  open: 'Đang xử lý',
  late: 'Trễ hạn',
  debt: 'Còn nợ',
  delivered: 'Đã giao đủ',
  cancelled: 'Đã hủy',
  all: 'Tất cả',
};

export default function SalesOrders() {
  const can = useApp((s) => s.can);
  const nav = useNavigate();
  const [status, setStatus] = useState<(typeof FILTERS)[number]>('open');
  const [q, setQ] = useState('');
  const [form, setForm] = useState(false);
  const qs = new URLSearchParams({ status, ...(q.trim() ? { q: q.trim() } : {}) }).toString();
  const list = useQuery({ queryKey: ['sales-orders', qs], queryFn: () => api.get<SoRowDto[]>(`/sales-orders?${qs}`) });
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Đơn hàng')}
        subtitle={t('Đơn của khách: xác nhận, lập lệnh sản xuất cho phần thiếu, giao hàng theo lô, thu tiền')}
        actions={
          can('order.create') && (
            <Button onClick={() => setForm(true)} data-tour="so-new">
              <Plus size={16} /> {t('Đơn mới')}
            </Button>
          )
        }
      />
      <div data-tour="so-filter">
        <Tabs value={status} onChange={setStatus} items={FILTERS.map((f) => ({ id: f, label: t(FILTER_LABELS[f]) }))} />
        <div className="relative max-w-sm">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder={t('Mã đơn, tên khách, số điện thoại')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {list.isLoading ? (
        <Loading />
      ) : !list.data?.length ? (
        <Empty title={t('Không có đơn nào')} />
      ) : (
        <Card flush tour="so-list">
          <Table head={[t('Mã đơn'), t('Khách hàng'), t('Hàng'), t('Hẹn giao'), t('Đã giao'), t('Tổng tiền'), t('Còn nợ'), t('Trạng thái')]} right={[5, 6]}>
            {list.data.map((r) => (
              <tr key={r.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/sales-orders/${r.id}`)}>
                <Td className="font-medium text-brand-700">
                  <Link to={`/sales-orders/${r.id}`}>{r.code}</Link>
                </Td>
                <Td>
                  {r.customerName}
                  {r.customerPhone && <div className="text-xs text-slate-500">{r.customerPhone}</div>}
                </Td>
                <Td className="max-w-64 truncate text-slate-600">{r.summary}</Td>
                <Td className="whitespace-nowrap">
                  {fmtDateTime(r.dueAt)} {r.late && <LateBadge />}
                </Td>
                <Td className="w-28">
                  <Progress v={r.deliveredPct} />
                </Td>
                <Td r>{fmtVnd(r.total)}</Td>
                <Td r className={r.due > 0 ? 'text-red-600' : ''}>
                  {fmtVnd(r.due)}
                </Td>
                <Td>
                  <SoBadge s={r.status} />
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {form && <SoForm onClose={() => setForm(false)} onSaved={(so) => nav(`/sales-orders/${so.id}`)} />}
    </div>
  );
}

type Line = { id?: string; itemId: string; qty: number; unitPrice: number | '' };

/** Lập đơn mới hoặc sửa đơn (sửa bắt buộc lý do). Đơn giá để trống = giá bán của sản phẩm. */
export function SoForm({ so, onClose, onSaved }: { so?: SoDto; onClose: () => void; onSaved: (so: SoDto) => void }) {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const items = useQuery({ queryKey: ['items', 'finished'], queryFn: () => api.get<ItemDto[]>('/items?kind=finished') });
  const [key] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState(() => ({
    customerName: so?.customerName ?? '',
    customerPhone: so?.customerPhone ?? '',
    address: so?.address ?? '',
    dueAt: toLocalInput(so?.dueAt ?? Date.now() + 3 * 86_400_000),
    discount: so?.discount ?? 0,
    discountReason: so?.discountReason ?? '',
    note: so?.note ?? '',
    reason: '',
  }));
  const [lines, setLines] = useState<Line[]>(() => so?.lines.map((l) => ({ id: l.id, itemId: l.itemId, qty: l.qty, unitPrice: l.unitPrice })) ?? []);
  const active = (items.data ?? []).filter((i) => i.active);
  useEffect(() => {
    if (!so && lines.length === 0 && active[0]) setLines([{ itemId: active[0].id, qty: 1, unitPrice: '' }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.data]);
  const price = (l: Line) => (l.unitPrice === '' ? (active.find((i) => i.id === l.itemId)?.salePrice ?? 0) : l.unitPrice);
  const subtotal = lines.reduce((s, l) => s + price(l) * l.qty, 0);
  const save = async () => {
    setBusy(true);
    try {
      const body = {
        ...f,
        dueAt: fromLocalInput(f.dueAt),
        lines: lines.map((l) => ({ ...(l.id ? { id: l.id } : {}), itemId: l.itemId, qty: l.qty, ...(l.unitPrice === '' ? {} : { unitPrice: l.unitPrice }) })),
      };
      const r = so ? await api.put<SoDto>(`/sales-orders/${so.id}`, body) : await api.post<SoDto>('/sales-orders', { ...body, clientKey: key });
      await qc.invalidateQueries({ queryKey: ['sales-orders'] });
      await qc.invalidateQueries({ queryKey: ['sales-order'] });
      toast(so ? t('Đã lưu') : t('Đã lập đơn {c}', { c: r.code }));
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
      wide
      onClose={onClose}
      title={so ? t('Sửa đơn {c}', { c: so.code }) : t('Đơn hàng mới')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={busy} disabled={!lines.length || !f.customerName.trim() || (!!so && !f.reason.trim())} onClick={() => void save()}>
            {t('Lưu đơn')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Tên khách hàng')}>
          <Input autoFocus value={f.customerName} onChange={(e) => setF({ ...f, customerName: e.target.value })} />
        </Field>
        <Field label={t('Số điện thoại')}>
          <Input value={f.customerPhone} onChange={(e) => setF({ ...f, customerPhone: e.target.value })} />
        </Field>
        <Field label={t('Địa chỉ giao')}>
          <Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
        </Field>
        <Field label={t('Hẹn giao')}>
          <Input type="datetime-local" value={f.dueAt} onChange={(e) => setF({ ...f, dueAt: e.target.value })} />
        </Field>
      </div>
      <div className="mt-4 space-y-2">
        <div className="text-sm font-medium">{t('Sản phẩm')}</div>
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_5rem_8rem_2rem] items-center gap-2">
            <Select value={l.itemId} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, itemId: e.target.value } : x)))}>
              {active.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.code} · {it.name}
                </option>
              ))}
            </Select>
            <Input type="number" min={1} value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: Math.max(1, Math.round(Number(e.target.value) || 1)) } : x)))} aria-label={t('Số lượng')} />
            <Input
              type="number"
              min={0}
              disabled={!can('order.price')}
              placeholder={fmtVnd(price(l))}
              value={l.unitPrice}
              title={can('order.price') ? t('Để trống = giá bán') : t('Cần quyền đổi giá')}
              onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, unitPrice: e.target.value === '' ? '' : Math.max(0, Math.round(Number(e.target.value))) } : x)))}
              aria-label={t('Đơn giá')}
            />
            <button className="rounded p-1 text-slate-400 hover:text-red-600" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={t('Bỏ dòng')}>
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <Button size="sm" variant="outline" disabled={!active.length} onClick={() => setLines([...lines, { itemId: active[0]!.id, qty: 1, unitPrice: '' }])}>
          <Plus size={14} /> {t('Thêm sản phẩm')}
        </Button>
        {items.data && !active.length && <p className="text-sm text-amber-700">{t('Chưa có thành phẩm. Thêm ở màn Mặt hàng & kho.')}</p>}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {can('order.price') && (
          <>
            <Field label={t('Giảm giá (đ)')}>
              <Input type="number" min={0} value={f.discount || ''} onChange={(e) => setF({ ...f, discount: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
            </Field>
            <Field label={t('Lý do giảm giá')}>
              <Input value={f.discountReason} disabled={!f.discount} onChange={(e) => setF({ ...f, discountReason: e.target.value })} />
            </Field>
          </>
        )}
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        {so && (
          <Field label={t('Lý do sửa')} className="sm:col-span-2">
            <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
          </Field>
        )}
      </div>
      <div className="mt-3 text-right text-sm">
        {t('Tạm tính')}: <b className="tabular-nums">{fmtVnd(subtotal)}</b> · {t('Phải trả')}: <b className="tabular-nums">{fmtVnd(Math.max(0, subtotal - f.discount))}</b>
      </div>
    </Modal>
  );
}
