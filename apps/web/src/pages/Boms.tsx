// SPDX-License-Identifier: GPL-3.0-or-later
// Định mức BOM có phiên bản: mỗi bán thành phẩm / thành phẩm có nhiều phiên bản, một bản đang áp dụng.
// Bản đang áp dụng không sửa được — tạo phiên bản mới (chép từ bản cũ), sửa, rồi áp dụng; lệnh đã lập giữ bản cũ.
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { BOM_STATUS_LABELS, type BomDto, type ItemDto, type StageDto } from '@workshop/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtMilli, fmtNum, fmtVnd, toMilli } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Textarea, cx } from '../components/ui.tsx';
import { BomBadge, KindBadge, L, Table, Td } from '../components/ws.tsx';

export default function Boms() {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const items = useQuery({ queryKey: ['items', 'list', ''], queryFn: () => api.get<ItemDto[]>('/items') });
  const made = (items.data ?? []).filter((i) => i.kind !== 'material');
  const itemId = sp.get('item') || made[0]?.id || '';
  const item = made.find((i) => i.id === itemId);
  const boms = useQuery({ queryKey: ['boms', itemId], queryFn: () => api.get<BomDto[]>(`/boms?itemId=${itemId}`), enabled: !!itemId });
  const [form, setForm] = useState<{ base: BomDto | null; edit: boolean } | null>(null);
  const [openId, setOpenId] = useState('');
  const list = boms.data ?? [];
  const sel = list.find((b) => b.id === openId) ?? list.find((b) => b.status === 'active') ?? list[0];
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['boms'] });
    void qc.invalidateQueries({ queryKey: ['items'] });
  };
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => toast(errMsg(e), 'error') });
  return (
    <div className="space-y-4">
      <PageHeader title={t('Định mức (BOM)')} subtitle={t('Vật tư và tuyến công đoạn cho 1 sản phẩm; mỗi lần đổi là một phiên bản mới')} />
      {items.isLoading ? (
        <Loading />
      ) : !made.length ? (
        <Empty title={t('Chưa có bán thành phẩm / thành phẩm')}>{t('Thêm ở màn Mặt hàng & kho.')}</Empty>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[18rem_1fr]">
          <Card flush tour="bom-items">
            <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto">
              {made.map((i) => (
                <li key={i.id}>
                  <button
                    className={cx('flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50', i.id === itemId && 'bg-brand-50')}
                    onClick={() => {
                      setSp({ item: i.id });
                      setOpenId('');
                    }}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{i.name}</span>
                      <span className="text-xs text-slate-500">{i.code}</span>
                    </span>
                    {i.activeBomVersion ? <Badge color="emerald">v{i.activeBomVersion}</Badge> : <Badge color="amber">{t('Chưa có')}</Badge>}
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          <div className="space-y-4">
            {item && (
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">{item.name}</h2>
                <KindBadge k={item.kind} />
                <div className="flex flex-wrap gap-1">
                  {list.map((b) => (
                    <button key={b.id} onClick={() => setOpenId(b.id)} className={cx('rounded-full border px-2 py-0.5 text-xs', sel?.id === b.id ? 'border-brand-500 bg-brand-50' : 'border-slate-200')}>
                      v{b.version} · {t(BOM_STATUS_LABELS[b.status])}
                    </button>
                  ))}
                </div>
                {can('bom.manage') && (
                  <Button size="sm" className="ml-auto" onClick={() => setForm({ base: list.find((b) => b.status === 'active') ?? null, edit: false })} data-tour="bom-new">
                    {list.length ? <Copy size={16} /> : <Plus size={16} />} {list.length ? t('Tạo phiên bản mới') : t('Lập định mức')}
                  </Button>
                )}
              </div>
            )}
            {boms.isLoading ? (
              <Loading />
            ) : !sel ? (
              <Empty title={t('Sản phẩm này chưa có định mức')} />
            ) : (
              <Card
                tour="bom-detail"
                title={
                  <span className="flex items-center gap-2">
                    {t('Phiên bản {v}', { v: sel.version })} <BomBadge s={sel.status} />
                  </span>
                }
                actions={
                  can('bom.manage') &&
                  sel.status === 'draft' && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setForm({ base: sel, edit: true })}>
                        <Pencil size={14} /> {t('Sửa')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => act.mutate(() => api.del(`/boms/${sel.id}`).then(() => (refresh(), setOpenId(''), toast(t('Đã xóa bản nháp')))))}>
                        <Trash2 size={14} />
                      </Button>
                      <Button size="sm" loading={act.isPending} onClick={() => act.mutate(() => api.post(`/boms/${sel.id}/activate`).then(() => (refresh(), toast(t('Đã áp dụng phiên bản {v}', { v: sel.version })))))}>
                        <CheckCircle2 size={14} /> {t('Áp dụng')}
                      </Button>
                    </>
                  )
                }
              >
                <div className="grid gap-4 lg:grid-cols-2">
                  <div>
                    <h3 className="mb-1 text-sm font-semibold">{t('Vật tư cho 1 {u}', { u: sel.unit })}</h3>
                    {sel.lines.length === 0 ? (
                      <p className="text-sm text-slate-500">{t('Không dùng vật tư')}</p>
                    ) : (
                      <Table head={[t('Thành phần'), t('Định mức'), t('Chi phí')]} right={[1, 2]}>
                        {sel.lines.map((l) => (
                          <tr key={l.componentId}>
                            <Td>
                              {l.name} {l.kind === 'semi' && <Badge color="violet">{t('BTP')}</Badge>}
                            </Td>
                            <Td r>
                              {fmtMilli(l.qtyMilli)} <span className="text-slate-400">{l.unit}</span>
                            </Td>
                            <Td r>{fmtVnd(l.cost)}</Td>
                          </tr>
                        ))}
                      </Table>
                    )}
                  </div>
                  <div>
                    <h3 className="mb-1 text-sm font-semibold">{t('Tuyến công đoạn')}</h3>
                    <Table head={[t('Công đoạn'), t('Giây / sản phẩm'), t('Công'), t('Máy')]} right={[1, 2, 3]}>
                      {sel.ops.map((o) => (
                        <tr key={o.seq}>
                          <Td>
                            {o.seq}. {o.stageName} {o.isQc && <Badge color="violet">QC</Badge>}
                          </Td>
                          <Td r>{fmtNum(o.stdSec)}</Td>
                          <Td r>{fmtVnd(o.laborCost)}</Td>
                          <Td r>{fmtVnd(o.machineCost)}</Td>
                        </tr>
                      ))}
                    </Table>
                  </div>
                </div>
                <div className="mt-4 max-w-md">
                  <L a={t('Vật tư')} b={fmtVnd(sel.materialStd)} />
                  <L a={t('Nhân công')} b={fmtVnd(sel.laborStd)} />
                  <L a={t('Giờ máy')} b={fmtVnd(sel.machineStd)} />
                  <L a={t('Giá thành định mức / {u}', { u: sel.unit })} b={fmtVnd(sel.stdUnitCost)} big />
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  {sel.createdBy} · {fmtDateTime(sel.createdAt)}
                  {sel.activatedAt ? ` · ${t('áp dụng')} ${fmtDateTime(sel.activatedAt)}` : ''}
                  {sel.note ? ` · ${sel.note}` : ''}
                </p>
              </Card>
            )}
          </div>
        </div>
      )}
      {form && item && (
        <BomForm
          item={item}
          base={form.base}
          edit={form.edit}
          components={(items.data ?? []).filter((i) => i.id !== item.id && i.kind !== 'finished' && i.active)}
          onClose={() => setForm(null)}
          onSaved={(b) => {
            refresh();
            setOpenId(b.id);
          }}
        />
      )}
    </div>
  );
}

function BomForm({ item, base, edit, components, onClose, onSaved }: { item: ItemDto; base: BomDto | null; edit: boolean; components: ItemDto[]; onClose: () => void; onSaved: (b: BomDto) => void }) {
  const stages = useQuery({ queryKey: ['stages'], queryFn: () => api.get<StageDto[]>('/stages') });
  const st = (stages.data ?? []).filter((s) => s.active);
  const [lines, setLines] = useState(() => base?.lines.map((l) => ({ componentId: l.componentId, qty: String(l.qtyMilli / 1000) })) ?? []);
  const [ops, setOps] = useState(() => base?.ops.map((o) => ({ stageId: o.stageId, stdSec: o.stdSec })) ?? []);
  const [note, setNote] = useState(edit ? (base?.note ?? '') : '');
  const m = useMutation({
    mutationFn: () => {
      const body = { itemId: item.id, note, lines: lines.map((l) => ({ componentId: l.componentId, qtyMilli: toMilli(l.qty) })), ops };
      return edit && base ? api.put<BomDto>(`/boms/${base.id}`, body) : api.post<BomDto>('/boms', body);
    },
    onSuccess: (b) => {
      toast(t('Đã lưu bản nháp v{v}. Bấm Áp dụng để dùng cho lệnh mới.', { v: b.version }));
      onSaved(b);
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={edit && base ? t('Sửa bản nháp v{v} · {n}', { v: base.version, n: item.name }) : t('Phiên bản mới · {n}', { n: item.name })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={!ops.length} onClick={() => m.mutate()}>
            {t('Lưu bản nháp')}
          </Button>
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-2">
          <div className="text-sm font-semibold">{t('Vật tư cho 1 {u}', { u: item.unit })}</div>
          {lines.map((l, i) => {
            const c = components.find((x) => x.id === l.componentId);
            return (
              <div key={i} className="grid grid-cols-[1fr_6rem_2rem] items-center gap-2">
                <Select value={l.componentId} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, componentId: e.target.value } : x)))}>
                  {components.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.code} · {x.name} ({x.unit})
                    </option>
                  ))}
                </Select>
                <Input inputMode="decimal" value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} aria-label={c?.unit ?? t('Định mức')} />
                <button className="rounded p-1 text-slate-400 hover:text-red-600" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={t('Bỏ dòng')}>
                  <Trash2 size={16} />
                </button>
              </div>
            );
          })}
          <Button size="sm" variant="outline" disabled={!components.length} onClick={() => setLines([...lines, { componentId: components[0]!.id, qty: '1' }])}>
            <Plus size={14} /> {t('Thêm vật tư')}
          </Button>
        </div>
        <div className="space-y-2">
          <div className="text-sm font-semibold">{t('Tuyến công đoạn (theo thứ tự)')}</div>
          {ops.map((o, i) => (
            <div key={i} className="grid grid-cols-[1.5rem_1fr_6rem_2rem] items-center gap-2">
              <span className="text-sm text-slate-500">{i + 1}.</span>
              <Select value={o.stageId} onChange={(e) => setOps(ops.map((x, j) => (j === i ? { ...x, stageId: e.target.value } : x)))}>
                {st.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.isQc ? ' (QC)' : ''}
                  </option>
                ))}
              </Select>
              <Input type="number" min={0} value={o.stdSec} onChange={(e) => setOps(ops.map((x, j) => (j === i ? { ...x, stdSec: Math.max(0, Math.round(Number(e.target.value) || 0)) } : x)))} aria-label={t('Giây / sản phẩm')} title={t('Giây / sản phẩm')} />
              <button className="rounded p-1 text-slate-400 hover:text-red-600" onClick={() => setOps(ops.filter((_, j) => j !== i))} aria-label={t('Bỏ dòng')}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <Button size="sm" variant="outline" disabled={!st.length} onClick={() => setOps([...ops, { stageId: st[0]!.id, stdSec: 60 }])}>
            <Plus size={14} /> {t('Thêm công đoạn')}
          </Button>
          {stages.data && !st.length && <p className="text-sm text-amber-700">{t('Chưa có công đoạn. Thêm ở màn Công đoạn & máy.')}</p>}
        </div>
      </div>
      <Field label={t('Ghi chú phiên bản')} className="mt-4">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Modal>
  );
}
