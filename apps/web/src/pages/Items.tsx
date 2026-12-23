// SPDX-License-Identifier: GPL-3.0-or-later
// Mặt hàng & kho: vật tư, bán thành phẩm, thành phẩm; tồn theo lô (nhập kho, hủy, kiểm kê có lý do); sổ kho.
import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { ITEM_KINDS, ITEM_KIND_LABELS, LOT_SOURCE_LABELS, MOVE_KINDS, MOVE_KIND_LABELS, type ItemDto, type ItemKind, type LotDto, type MoveDto } from '@workshop/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtMilli, fmtVnd, fromLocalInput, toMilli } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Switch, Tabs, Textarea } from '../components/ui.tsx';
import { KindBadge, Q, Table, Td } from '../components/ws.tsx';

type Tab = 'items' | 'lots' | 'moves';

export default function Items() {
  const can = useApp((s) => s.can);
  const [tab, setTab] = useState<Tab>('items');
  const [kind, setKind] = useState<ItemKind | ''>('');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<ItemDto | null | 'new'>(null);
  const [receipt, setReceipt] = useState<ItemDto | null | 'any'>(null);
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Mặt hàng & kho')}
        subtitle={t('Tồn kho theo lô: không lô nào âm, cấp theo lô hết hạn trước rồi nhập trước')}
        actions={
          <div className="flex gap-2">
            {can('stock.manage') && (
              <Button variant="outline" onClick={() => setReceipt('any')} data-tour="items-receipt">
                <Plus size={16} /> {t('Nhập kho')}
              </Button>
            )}
            {can('catalog.manage') && (
              <Button onClick={() => setEdit('new')} data-tour="items-new">
                <Plus size={16} /> {t('Mặt hàng mới')}
              </Button>
            )}
          </div>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: 'items', label: t('Mặt hàng') },
          { id: 'lots', label: t('Lô đang tồn') },
          { id: 'moves', label: t('Sổ kho') },
        ]}
      />
      <div className="flex flex-wrap gap-2" data-tour="items-filter">
        <div className="relative w-full max-w-xs">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder={tab === 'lots' ? t('Mã lô, mã hàng, số lô nhà cung cấp') : t('Mã, tên')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {tab !== 'moves' && (
          <Select className="w-48" value={kind} onChange={(e) => setKind(e.target.value as ItemKind | '')}>
            <option value="">{t('Tất cả loại')}</option>
            {ITEM_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(ITEM_KIND_LABELS[k])}
              </option>
            ))}
          </Select>
        )}
      </div>
      {tab === 'items' && <ItemList kind={kind} q={q} onEdit={setEdit} onReceipt={setReceipt} />}
      {tab === 'lots' && <LotList kind={kind} q={q} />}
      {tab === 'moves' && <MoveList />}
      {edit && <ItemForm item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {receipt && <ReceiptModal item={receipt === 'any' ? null : receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}

function ItemList({ kind, q, onEdit, onReceipt }: { kind: string; q: string; onEdit: (i: ItemDto) => void; onReceipt: (i: ItemDto) => void }) {
  const can = useApp((s) => s.can);
  const qs = new URLSearchParams({ ...(kind ? { kind } : {}), ...(q.trim() ? { q: q.trim() } : {}) }).toString();
  const list = useQuery({ queryKey: ['items', 'list', qs], queryFn: () => api.get<ItemDto[]>(`/items?${qs}`) });
  if (list.isLoading) return <Loading />;
  if (!list.data?.length) return <Empty title={t('Chưa có mặt hàng nào')}>{t('Thêm vật tư, bán thành phẩm và thành phẩm, hoặc nạp dữ liệu mẫu ở Cài đặt.')}</Empty>;
  return (
    <Card flush tour="items-list">
      <Table head={[t('Mã'), t('Tên'), t('Loại'), t('Tồn'), t('Giá trị tồn'), t('Giá định mức'), t('Giá bán'), t('Định mức'), '']} right={[3, 4, 5, 6]}>
        {list.data.map((i) => (
          <tr key={i.id} className={i.active ? '' : 'opacity-50'}>
            <Td className="font-medium">{i.code}</Td>
            <Td>
              {i.name}
              {i.low && (
                <Badge color="red" className="ml-2">
                  {t('Dưới mức tối thiểu')}
                </Badge>
              )}
            </Td>
            <Td>
              <KindBadge k={i.kind} />
            </Td>
            <Td r>
              <Q m={i.stockMilli} unit={i.unit} />
            </Td>
            <Td r>{fmtVnd(i.value)}</Td>
            <Td r>{fmtVnd(i.stdCost)}</Td>
            <Td r>{i.kind === 'finished' ? fmtVnd(i.salePrice) : ''}</Td>
            <Td>{i.kind === 'material' ? '' : i.activeBomVersion ? <Link to={`/boms?item=${i.id}`} className="text-brand-700 hover:underline">v{i.activeBomVersion}</Link> : <span className="text-amber-700">{t('Chưa có')}</span>}</Td>
            <Td className="whitespace-nowrap text-right">
              {can('stock.manage') && i.kind === 'material' && (
                <Button size="xs" variant="ghost" onClick={() => onReceipt(i)}>
                  <Plus size={14} /> {t('Nhập')}
                </Button>
              )}
              {can('catalog.manage') && (
                <Button size="xs" variant="ghost" onClick={() => onEdit(i)} aria-label={t('Sửa')}>
                  <Pencil size={14} />
                </Button>
              )}
            </Td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

function LotList({ kind, q }: { kind: string; q: string }) {
  const can = useApp((s) => s.can);
  const [all, setAll] = useState(false);
  const [adj, setAdj] = useState<{ lot: LotDto; kind: 'scrap' | 'count' } | null>(null);
  const qs = new URLSearchParams({ ...(kind ? { kind } : {}), ...(q.trim() ? { q: q.trim() } : {}), ...(all ? { all: 'true' } : {}) }).toString();
  const list = useQuery({ queryKey: ['items', 'lots', qs], queryFn: () => api.get<LotDto[]>(`/lots?${qs}`) });
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <Switch checked={all} onChange={setAll} label={t('Gồm cả lô đã hết')} />
        <span>{t('Gồm cả lô đã hết')}</span>
      </label>
      {list.isLoading ? (
        <Loading />
      ) : !list.data?.length ? (
        <Empty title={t('Không có lô nào')} />
      ) : (
        <Card flush tour="lots-list">
          <Table head={[t('Lô'), t('Mặt hàng'), t('Nguồn'), t('Nhập'), t('Còn'), t('Giá / đơn vị'), t('Nhập lúc'), t('Hạn dùng'), '']} right={[3, 4, 5]}>
            {list.data.map((l) => (
              <tr key={l.id}>
                <Td className="font-medium">
                  <Link to={`/trace?code=${encodeURIComponent(l.code)}`} className="text-brand-700 hover:underline">
                    {l.code}
                  </Link>
                </Td>
                <Td>
                  {l.itemName}
                  {l.supplierLot && <div className="text-xs text-slate-500">{t('Lô nhà cung cấp')}: {l.supplierLot}</div>}
                </Td>
                <Td className="text-xs">
                  {t(LOT_SOURCE_LABELS[l.source])}
                  <div className="text-slate-500">{l.woCode || l.supplier}</div>
                </Td>
                <Td r>{fmtMilli(l.qtyInMilli)}</Td>
                <Td r className="font-semibold">
                  <Q m={l.qtyLeftMilli} unit={l.unit} />
                </Td>
                <Td r>{fmtVnd(l.unitCost)}</Td>
                <Td className="whitespace-nowrap text-slate-500">{fmtDateTime(l.receivedAt)}</Td>
                <Td className={l.expired ? 'whitespace-nowrap text-red-600' : 'whitespace-nowrap'}>{l.expiresAt ? fmtDateTime(l.expiresAt) : '—'}</Td>
                <Td className="whitespace-nowrap text-right">
                  {can('stock.manage') && l.qtyLeftMilli > 0 && (
                    <>
                      <Button size="xs" variant="ghost" onClick={() => setAdj({ lot: l, kind: 'scrap' })} title={t('Hủy / phế liệu')}>
                        <Trash2 size={14} />
                      </Button>
                      <Button size="xs" variant="ghost" onClick={() => setAdj({ lot: l, kind: 'count' })} title={t('Kiểm kê')}>
                        <ClipboardList size={14} />
                      </Button>
                    </>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {adj && <AdjustModal lot={adj.lot} kind={adj.kind} onClose={() => setAdj(null)} />}
    </>
  );
}

function MoveList() {
  const [f, setF] = useState({ kind: '' });
  const qs = new URLSearchParams({ ...(f.kind ? { kind: f.kind } : {}) }).toString();
  const list = useQuery({ queryKey: ['items', 'moves', qs], queryFn: () => api.get<MoveDto[]>(`/moves?${qs}`) });
  return (
    <>
      <Select className="w-56" value={f.kind} onChange={(e) => setF({ kind: e.target.value })}>
        <option value="">{t('Mọi loại phát sinh')}</option>
        {MOVE_KINDS.map((k) => (
          <option key={k} value={k}>
            {t(MOVE_KIND_LABELS[k])}
          </option>
        ))}
      </Select>
      {list.isLoading ? (
        <Loading />
      ) : !list.data?.length ? (
        <Empty title={t('Chưa có phát sinh kho')} />
      ) : (
        <Card flush>
          <Table head={[t('Lúc'), t('Loại'), t('Mặt hàng'), t('Lô'), t('Số lượng'), t('Giá trị'), t('Chứng từ'), t('Lý do'), t('Người làm')]} right={[4, 5]}>
            {list.data.map((m) => (
              <tr key={m.id}>
                <Td className="whitespace-nowrap text-slate-500">{fmtDateTime(m.createdAt)}</Td>
                <Td>{t(MOVE_KIND_LABELS[m.kind])}</Td>
                <Td>{m.itemName}</Td>
                <Td className="text-xs">{m.lotCode}</Td>
                <Td r className={m.qtyMilli < 0 ? 'text-red-600' : 'text-emerald-700'}>
                  {m.qtyMilli > 0 ? '+' : ''}
                  {fmtMilli(m.qtyMilli)} <span className="text-slate-400">{m.unit}</span>
                </Td>
                <Td r>{fmtVnd(m.amount)}</Td>
                <Td className="text-xs">{m.refCode}</Td>
                <Td className="text-xs">{m.reason}</Td>
                <Td>{m.user}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  );
}

function ItemForm({ item, onClose }: { item: ItemDto | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    code: item?.code ?? '',
    name: item?.name ?? '',
    kind: item?.kind ?? ('material' as ItemKind),
    unit: item?.unit ?? '',
    min: item ? String(item.minMilli / 1000) : '0',
    stdCost: item?.stdCost ?? 0,
    salePrice: item?.salePrice ?? 0,
    shelfDays: item?.shelfDays ?? 0,
    note: item?.note ?? '',
    active: item?.active ?? true,
  });
  const m = useMutation({
    mutationFn: () => {
      const body = { ...f, minMilli: toMilli(f.min) };
      return item ? api.put(`/items/${item.id}`, body) : api.post('/items', body);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['items'] });
      toast(t('Đã lưu'));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const n = (k: 'stdCost' | 'salePrice' | 'shelfDays') => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) });
  return (
    <Modal
      open
      onClose={onClose}
      title={item ? t('Sửa {n}', { n: item.name }) : t('Mặt hàng mới')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} onClick={() => m.mutate()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Mã')}>
          <Input autoFocus value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
        </Field>
        <Field label={t('Loại')}>
          <Select value={f.kind} disabled={!!item} onChange={(e) => setF({ ...f, kind: e.target.value as ItemKind })}>
            {ITEM_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(ITEM_KIND_LABELS[k])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Tên')} className="sm:col-span-2">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t('Đơn vị tính')}>
          <Input value={f.unit} placeholder={t('kg, m, cái, tấm…')} onChange={(e) => setF({ ...f, unit: e.target.value })} />
        </Field>
        <Field label={t('Tồn tối thiểu')}>
          <Input inputMode="decimal" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} />
        </Field>
        {f.kind === 'material' ? (
          <Field label={t('Giá định mức / đơn vị')}>
            <Input type="number" min={0} value={f.stdCost || ''} onChange={n('stdCost')} />
          </Field>
        ) : (
          <Field label={t('Giá định mức / đơn vị')} hint={t('Tự tính khi áp dụng định mức')}>
            <Input value={fmtVnd(f.stdCost)} disabled />
          </Field>
        )}
        {f.kind === 'finished' && (
          <Field label={t('Giá bán / đơn vị')}>
            <Input type="number" min={0} value={f.salePrice || ''} onChange={n('salePrice')} />
          </Field>
        )}
        <Field label={t('Hạn dùng của lô (ngày)')} hint={t('0 = không theo dõi hạn')}>
          <Input type="number" min={0} value={f.shelfDays || ''} onChange={n('shelfDays')} />
        </Field>
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={f.active} onChange={(v) => setF({ ...f, active: v })} label={t('Đang dùng')} />
          <span>{t('Đang dùng')}</span>
        </label>
      </div>
    </Modal>
  );
}

function ReceiptModal({ item, onClose }: { item: ItemDto | null; onClose: () => void }) {
  const qc = useQueryClient();
  const items = useQuery({ queryKey: ['items', 'list', ''], queryFn: () => api.get<ItemDto[]>('/items') });
  const [key] = useState(newKey);
  const [f, setF] = useState({ itemId: item?.id ?? '', qty: '', unitCost: item?.stdCost ?? 0, source: 'purchase', supplier: '', supplierLot: '', expiresAt: '', note: '' });
  const list = (items.data ?? []).filter((i) => i.active);
  const itemId = f.itemId || list[0]?.id || '';
  const cur = list.find((i) => i.id === itemId);
  const m = useMutation({
    mutationFn: () =>
      api.post<LotDto>('/lots', {
        clientKey: key,
        itemId,
        qtyMilli: toMilli(f.qty),
        unitCost: f.unitCost,
        source: f.source,
        supplier: f.supplier,
        supplierLot: f.supplierLot,
        expiresAt: f.expiresAt ? fromLocalInput(`${f.expiresAt}T23:59`) : null,
        note: f.note,
      }),
    onSuccess: (lot) => {
      void qc.invalidateQueries({ queryKey: ['items'] });
      toast(t('Đã nhập lô {c}', { c: lot.code }));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Nhập kho một lô')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={!itemId || toMilli(f.qty) <= 0} onClick={() => m.mutate()}>
            {t('Nhập kho')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Mặt hàng')} className="sm:col-span-2">
          <Select
            value={itemId}
            onChange={(e) => {
              const it = list.find((i) => i.id === e.target.value);
              setF({ ...f, itemId: e.target.value, unitCost: it?.stdCost ?? 0 });
            }}
          >
            {list.map((i) => (
              <option key={i.id} value={i.id}>
                {i.code} · {i.name} ({t(ITEM_KIND_LABELS[i.kind])})
              </option>
            ))}
          </Select>
        </Field>
        <Field label={`${t('Số lượng')}${cur ? ` (${cur.unit})` : ''}`}>
          <Input inputMode="decimal" autoFocus value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} />
        </Field>
        <Field label={t('Giá / đơn vị')}>
          <Input type="number" min={0} value={f.unitCost || ''} onChange={(e) => setF({ ...f, unitCost: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
        </Field>
        <Field label={t('Nguồn')}>
          <Select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
            <option value="purchase">{t(LOT_SOURCE_LABELS.purchase)}</option>
            <option value="opening">{t(LOT_SOURCE_LABELS.opening)}</option>
          </Select>
        </Field>
        <Field label={t('Hạn dùng')} hint={cur?.shelfDays ? t('Trống = tự tính {n} ngày', { n: cur.shelfDays }) : undefined}>
          <Input type="date" value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} />
        </Field>
        <Field label={t('Nhà cung cấp')}>
          <Input value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} />
        </Field>
        <Field label={t('Số lô nhà cung cấp')}>
          <Input value={f.supplierLot} onChange={(e) => setF({ ...f, supplierLot: e.target.value })} />
        </Field>
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
      <p className="mt-3 text-right text-sm">
        {t('Thành tiền')}: <b className="tabular-nums">{fmtVnd(Math.round((toMilli(f.qty) * f.unitCost) / 1000))}</b>
      </p>
    </Modal>
  );
}

function AdjustModal({ lot, kind, onClose }: { lot: LotDto; kind: 'scrap' | 'count'; onClose: () => void }) {
  const qc = useQueryClient();
  const [key] = useState(newKey);
  const [qty, setQty] = useState(kind === 'count' ? String(lot.qtyLeftMilli / 1000) : '');
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/lots/${lot.id}/adjust`, { clientKey: key, kind, qtyMilli: toMilli(qty), reason }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['items'] });
      toast(t('Đã cập nhật'));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`${kind === 'scrap' ? t('Hủy / phế liệu') : t('Kiểm kê')} · ${lot.code}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button variant={kind === 'scrap' ? 'danger' : 'primary'} loading={m.isPending} disabled={!reason.trim() || qty === ''} onClick={() => m.mutate()}>
            {t('Xác nhận')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-600">
        {lot.itemName} · {t('còn {q} {u}', { q: fmtMilli(lot.qtyLeftMilli), u: lot.unit })}
      </p>
      <Field label={kind === 'scrap' ? t('Số lượng hủy') : t('Số đếm thực tế')}>
        <Input inputMode="decimal" autoFocus value={qty} onChange={(e) => setQty(e.target.value)} />
      </Field>
      <Field label={t('Lý do')} className="mt-3">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Modal>
  );
}
