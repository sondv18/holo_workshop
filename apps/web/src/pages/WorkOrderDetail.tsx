// SPDX-License-Identifier: GPL-3.0-or-later
// Chi tiết lệnh sản xuất: phát lệnh (kiểm vật tư) → cấp / trả vật tư theo lô → ghi sản lượng từng công đoạn
// (đạt / lỗi / làm lại, giờ máy, giờ công) → nhập kho → quyết toán giá thành thực tế so định mức.
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, PackageCheck, PackageMinus, PackagePlus, Pencil, Play, Printer, Calculator, XCircle } from 'lucide-react';
import { WO_EVENT_LABELS, type MachineDto, type WoDetailDto, type WoDto, type WoOpDto } from '@workshop/shared';
import { api, ApiError, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDate, fmtDateTime, fmtMilli, fmtNum, fmtVnd, toMilli } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { printUrl } from '../lib/print.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select } from '../components/ui.tsx';
import { L, LateBadge, Progress, Q, ReasonModal, Table, Td, WoBadge } from '../components/ws.tsx';
import { WoForm } from './WorkOrders.tsx';

type Dlg = '' | 'edit' | 'cancel' | 'issue' | 'return' | 'receive' | 'close' | { short: { name: string; needMilli: number; stockMilli: number }[] } | { op: WoOpDto };

export default function WorkOrderDetail() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const q = useQuery({ queryKey: ['work-order', id], queryFn: () => api.get<WoDetailDto>(`/work-orders/${id}`) });
  const [dlg, setDlg] = useState<Dlg>('');
  const done = (msg: string) => {
    void qc.invalidateQueries({ queryKey: ['work-order', id] });
    void qc.invalidateQueries({ queryKey: ['work-orders'] });
    void qc.invalidateQueries({ queryKey: ['items'] });
    toast(msg);
    setDlg('');
  };
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => toast(errMsg(e), 'error') });
  const release = (override = false, reason = '') =>
    act.mutate(() =>
      api
        .post(`/work-orders/${id}/release`, { clientKey: newKey(), override, reason })
        .then(() => done(t('Đã phát lệnh')))
        .catch((e) => {
          if (e instanceof ApiError && e.code === 'SHORTAGE' && Array.isArray(e.details)) setDlg({ short: e.details });
          else throw e;
        }),
    );
  if (q.isLoading || !q.data) return <Loading />;
  const { wo, reports, events } = q.data;
  const running = wo.status === 'released' || wo.status === 'in_progress';
  const last = wo.ops[wo.ops.length - 1];
  const canReceive = running && !!last && last.goodQty > wo.receivedQty;
  return (
    <div className="space-y-4">
      <PageHeader
        back={<Link to="/work-orders">← {t('Lệnh sản xuất')}</Link>}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {wo.code} <WoBadge s={wo.status} /> {wo.late && <LateBadge />}
          </span>
        }
        subtitle={`${wo.itemName} · ${fmtNum(wo.qty)} ${wo.unit} · BOM v${wo.bomVersion} · ${t('kế hoạch')} ${fmtDate(wo.planDay)}${wo.soCode ? ` · ${wo.soCode} ${wo.customerName}` : ''}`}
        actions={
          <div className="flex flex-wrap gap-2" data-tour="wo-actions">
            {wo.status === 'planned' && can('production.plan') && (
              <Button size="sm" loading={act.isPending} onClick={() => release()}>
                <Play size={16} /> {t('Phát lệnh')}
              </Button>
            )}
            {running && can('stock.issue') && (
              <>
                <Button size="sm" variant="outline" onClick={() => setDlg('issue')}>
                  <PackageMinus size={16} /> {t('Cấp vật tư')}
                </Button>
                {wo.materials.some((m) => m.lots.length) && (
                  <Button size="sm" variant="ghost" onClick={() => setDlg('return')}>
                    <PackagePlus size={16} /> {t('Trả vật tư')}
                  </Button>
                )}
              </>
            )}
            {canReceive && can('stock.issue') && (
              <Button size="sm" onClick={() => setDlg('receive')}>
                <PackageCheck size={16} /> {t('Nhập kho')}
              </Button>
            )}
            {running && can('production.plan') && (
              <Button size="sm" variant="outline" onClick={() => setDlg('close')}>
                <Calculator size={16} /> {t('Quyết toán')}
              </Button>
            )}
            {wo.status === 'planned' && can('production.plan') && (
              <Button size="sm" variant="ghost" onClick={() => setDlg('edit')}>
                <Pencil size={16} /> {t('Sửa')}
              </Button>
            )}
            {(wo.status === 'planned' || running) && can('production.plan') && wo.receivedQty === 0 && (
              <Button size="sm" variant="ghost" onClick={() => setDlg('cancel')}>
                <XCircle size={16} /> {t('Hủy lệnh')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => void printUrl(`/print/work-order/${wo.id}`)} title={t('In lệnh sản xuất')}>
              <Printer size={16} />
            </Button>
          </div>
        }
      />
      <div className="grid gap-3 sm:grid-cols-4">
        <Tile label={t('Đã nhập kho')} v={`${fmtNum(wo.receivedQty)} / ${fmtNum(wo.qty)}`} extra={<Progress v={wo.progress} />} />
        <Tile label={t('Đạt ở công đoạn cuối')} v={fmtNum(wo.goodQty)} />
        <Tile label={t('Lỗi · làm lại')} v={`${fmtNum(wo.scrapQty)} · ${fmtNum(wo.reworkQty)}`} tone={wo.scrapQty ? 'text-red-600' : undefined} />
        <Tile label={t('Dở dang trên tuyến')} v={fmtNum(wo.wipQty)} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={t('Công đoạn')} flush tour="wo-ops">
            <Table head={[t('Công đoạn'), t('Vào'), t('Đạt'), t('Lỗi'), t('Làm lại'), t('Đang chờ'), t('Giờ máy · công (phút)'), '']} right={[1, 2, 3, 4, 5, 6]}>
              {wo.ops.map((o) => (
                <tr key={o.id}>
                  <Td>
                    {o.seq}. {o.stageName} {o.isQc && <Badge color="violet">QC</Badge>}
                    <div className="text-xs text-slate-500">{t('chuẩn {s} giây / sản phẩm', { s: fmtNum(o.stdSec) })}</div>
                  </Td>
                  <Td r>{fmtNum(o.inputQty)}</Td>
                  <Td r className="text-emerald-700">{fmtNum(o.goodQty)}</Td>
                  <Td r className={o.scrapQty ? 'text-red-600' : ''}>{fmtNum(o.scrapQty)}</Td>
                  <Td r>{fmtNum(o.reworkQty)}</Td>
                  <Td r className="font-semibold">{fmtNum(o.waitingQty)}</Td>
                  <Td r>
                    {fmtNum(o.machineMin)} · {fmtNum(o.laborMin)}
                  </Td>
                  <Td>
                    {running && can('production.report') && (!o.isQc || can('qc.check')) && (
                      <Button size="xs" variant={o.waitingQty > 0 ? 'primary' : 'outline'} onClick={() => setDlg({ op: o })}>
                        <ClipboardCheck size={14} /> {t('Ghi sản lượng')}
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title={t('Vật tư theo định mức')} flush tour="wo-materials">
            <Table head={[t('Vật tư'), t('Cần'), t('Đã cấp'), t('Tồn kho'), t('Lô đã cấp')]} right={[1, 2, 3]}>
              {wo.materials.map((m) => (
                <tr key={m.itemId}>
                  <Td>
                    {m.code} · {m.name}
                    <div className="text-xs text-slate-500">{t('{q} {u} / sản phẩm', { q: fmtMilli(m.perUnitMilli), u: m.unit })}</div>
                  </Td>
                  <Td r>
                    <Q m={m.requiredMilli} unit={m.unit} />
                  </Td>
                  <Td r className={m.issuedMilli > m.requiredMilli ? 'text-amber-700' : m.issuedMilli >= m.requiredMilli ? 'text-emerald-700' : ''}>
                    {fmtMilli(m.issuedMilli)}
                  </Td>
                  <Td r className={m.stockMilli < m.requiredMilli - m.issuedMilli ? 'text-red-600' : ''}>{fmtMilli(m.stockMilli)}</Td>
                  <Td className="text-xs">{m.lots.map((l) => `${l.lotCode} (${fmtMilli(l.qtyMilli)})`).join(', ')}</Td>
                </tr>
              ))}
            </Table>
          </Card>
          {reports.length > 0 && (
            <Card title={t('Nhật ký sản lượng')} flush>
              <Table head={[t('Lúc'), t('Công đoạn'), t('Đạt'), t('Lỗi'), t('Làm lại'), t('Máy · phút'), t('Công · phút'), t('Lý do'), t('Người ghi')]} right={[2, 3, 4, 6]}>
                {reports.map((r) => (
                  <tr key={r.id}>
                    <Td className="whitespace-nowrap text-slate-500">{fmtDateTime(r.createdAt)}</Td>
                    <Td>{r.stageName}</Td>
                    <Td r>{fmtNum(r.goodQty)}</Td>
                    <Td r>{fmtNum(r.scrapQty)}</Td>
                    <Td r>{fmtNum(r.reworkQty)}</Td>
                    <Td>{r.machineName ? `${r.machineName} · ${fmtNum(r.machineMin)}` : '—'}</Td>
                    <Td r>{fmtNum(r.laborMin)}</Td>
                    <Td>{r.reason}</Td>
                    <Td>{r.user}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </div>
        <div className="space-y-4">
          {can('cost.view') && <CostCard wo={wo} />}
          {wo.lots.length > 0 && (
            <Card title={t('Lô đã nhập kho')}>
              {wo.lots.map((l) => (
                <L key={l.id} a={<Link to={`/trace?code=${l.code}`} className="text-brand-700 hover:underline">{l.code}</Link>} b={<Q m={l.qtyMilli} unit={wo.unit} />} />
              ))}
            </Card>
          )}
          <Card title={t('Diễn biến')}>
            <ul className="space-y-1 text-xs text-slate-600">
              {events.map((e, i) => (
                <li key={i}>
                  {fmtDateTime(e.createdAt)} · {e.user} · {t(WO_EVENT_LABELS[e.kind] ?? e.kind)}
                  {e.detail ? ` · ${e.detail}` : ''}
                  {e.reason ? ` · ${e.reason}` : ''}
                </li>
              ))}
            </ul>
            {wo.cancelReason && <p className="mt-2 text-sm text-red-600">{t('Lý do hủy')}: {wo.cancelReason}</p>}
            {wo.closeNote && <p className="mt-2 text-sm text-slate-600">{t('Ghi chú quyết toán')}: {wo.closeNote}</p>}
          </Card>
        </div>
      </div>
      {dlg === 'edit' && <WoForm wo={wo} onClose={() => setDlg('')} onSaved={() => done(t('Đã lưu'))} />}
      {dlg === 'cancel' && (
        <ReasonModal
          title={t('Hủy lệnh {c}', { c: wo.code })}
          label={t('Lý do hủy')}
          confirm={t('Hủy lệnh')}
          danger
          busy={act.isPending}
          onClose={() => setDlg('')}
          onOk={(reason) => act.mutate(() => api.post(`/work-orders/${id}/cancel`, { reason }).then(() => done(t('Đã hủy lệnh'))))}
        >
          <p className="mb-3 text-sm text-slate-600">{t('Vật tư đã cấp sẽ được trả về đúng lô.')}</p>
        </ReasonModal>
      )}
      {typeof dlg === 'object' && 'short' in dlg && (
        <ReasonModal
          title={t('Thiếu vật tư')}
          label={t('Lý do vẫn phát lệnh')}
          confirm={t('Vẫn phát lệnh')}
          danger
          busy={act.isPending}
          onClose={() => setDlg('')}
          onOk={(reason) => release(true, reason)}
        >
          <ul className="mb-3 space-y-1 text-sm">
            {dlg.short.map((s) => (
              <li key={s.name} className="flex justify-between">
                <span>{s.name}</span>
                <span className="tabular-nums text-red-600">
                  {t('cần {a}, còn {b}', { a: fmtMilli(s.needMilli), b: fmtMilli(s.stockMilli) })}
                </span>
              </li>
            ))}
          </ul>
          {!can('stock.override') && <p className="mb-3 text-sm text-amber-700">{t('Cần quyền phát lệnh khi thiếu vật tư. Hãy nhập kho thêm hoặc nhờ quản lý.')}</p>}
        </ReasonModal>
      )}
      {typeof dlg === 'object' && 'op' in dlg && <OpReportModal wo={wo} op={dlg.op} onClose={() => setDlg('')} onDone={done} />}
      {dlg === 'issue' && <IssueModal wo={wo} onClose={() => setDlg('')} onDone={done} />}
      {dlg === 'return' && <ReturnModal wo={wo} onClose={() => setDlg('')} onDone={done} />}
      {dlg === 'receive' && <ReceiveModal wo={wo} onClose={() => setDlg('')} onDone={done} />}
      {dlg === 'close' && (
        <ReasonModal
          title={t('Quyết toán lệnh {c}', { c: wo.code })}
          label={t('Ghi chú / lý do (bắt buộc khi nhập thiếu hoặc còn dở dang)')}
          confirm={t('Quyết toán')}
          busy={act.isPending}
          onClose={() => setDlg('')}
          onOk={(reason) => act.mutate(() => api.post(`/work-orders/${id}/close`, { clientKey: newKey(), reason }).then(() => done(t('Đã quyết toán lệnh'))))}
        >
          <p className="mb-3 text-sm text-slate-600">
            {t('Chốt chi phí thực tế, cập nhật giá thành của các lô đã nhập kho. Sau quyết toán không ghi thêm sản lượng hay cấp vật tư.')}
          </p>
          <L a={t('Đã nhập kho')} b={`${fmtNum(wo.receivedQty)} / ${fmtNum(wo.qty)}`} />
          <L a={t('Dở dang trên tuyến')} b={fmtNum(wo.wipQty)} />
        </ReasonModal>
      )}
    </div>
  );
}

const Tile = ({ label, v, tone, extra }: { label: string; v: string; tone?: string; extra?: React.ReactNode }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
    <div className="text-xs text-slate-500">{label}</div>
    <div className={['mt-1 text-lg font-bold tabular-nums', tone ?? ''].join(' ')}>{v}</div>
    {extra && <div className="mt-1">{extra}</div>}
  </div>
);

function CostCard({ wo }: { wo: WoDto }) {
  const c = wo.cost;
  const row = (label: string, std: number, act: number) => (
    <tr>
      <Td>{label}</Td>
      <Td r>{fmtVnd(std)}</Td>
      <Td r>{fmtVnd(act)}</Td>
      <Td r className={act - std > 0 ? 'text-red-600' : 'text-emerald-700'}>{fmtVnd(act - std)}</Td>
    </tr>
  );
  return (
    <Card title={t('Giá thành')} flush tour="wo-cost">
      <Table head={['', t('Định mức'), t('Thực tế'), t('Chênh lệch')]} right={[1, 2, 3]}>
        {row(t('Vật tư'), c.materialStd, c.materialActual)}
        {row(t('Nhân công'), c.laborStd, c.laborActual)}
        {row(t('Giờ máy'), c.machineStd, c.machineActual)}
        <tr className="font-semibold">
          <Td>{t('Tổng')}</Td>
          <Td r>{fmtVnd(c.std)}</Td>
          <Td r>{fmtVnd(c.actual)}</Td>
          <Td r className={c.variance > 0 ? 'text-red-600' : 'text-emerald-700'}>{fmtVnd(c.variance)}</Td>
        </tr>
      </Table>
      <div className="px-4 py-2">
        <L a={t('Giá thành / sản phẩm: định mức · thực tế')} b={`${fmtVnd(c.unitStd)} · ${c.unitActual ? fmtVnd(c.unitActual) : '—'}`} />
        <L a={t('Chi phí còn nằm ở dở dang')} b={fmtVnd(c.wipValue)} />
      </div>
    </Card>
  );
}

function OpReportModal({ wo, op, onClose, onDone }: { wo: WoDto; op: WoOpDto; onClose: () => void; onDone: (m: string) => void }) {
  const machines = useQuery({ queryKey: ['machines'], queryFn: () => api.get<MachineDto[]>('/machines') });
  const mine = (machines.data ?? []).filter((m) => m.stageId === op.stageId && m.status === 'active');
  const [key] = useState(newKey);
  const [f, setF] = useState({ goodQty: op.waitingQty, scrapQty: 0, reworkQty: 0, machineId: '', machineMin: 0, laborMin: Math.round((op.stdSec * op.waitingQty) / 60), reason: '', note: '' });
  const machineId = f.machineId || mine[0]?.id || '';
  const needReason = f.scrapQty > 0 || f.reworkQty > 0;
  const over = f.goodQty + f.scrapQty > op.waitingQty;
  const m = useMutation({
    mutationFn: () => api.post(`/work-orders/${wo.id}/report`, { clientKey: key, opId: op.id, ...f, machineId: machineId || null, machineMin: machineId ? f.machineMin : 0 }),
    onSuccess: () => onDone(t('Đã ghi sản lượng')),
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const num = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) });
  return (
    <Modal
      open
      onClose={onClose}
      title={`${op.stageName} · ${wo.code}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={over || (needReason && !f.reason.trim())} onClick={() => m.mutate()}>
            {t('Ghi sản lượng')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-600">
        {t('Đang chờ ở công đoạn: {n}. Số làm lại vẫn ở lại công đoạn này để làm tiếp.', { n: fmtNum(op.waitingQty) })}
        {op.isQc && ` ${t('Đây là công đoạn kiểm tra chất lượng: số lỗi là số không đạt.')}`}
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('Đạt')}>
          <Input type="number" min={0} autoFocus value={f.goodQty} onChange={num('goodQty')} />
        </Field>
        <Field label={t('Lỗi / phế')}>
          <Input type="number" min={0} value={f.scrapQty} onChange={num('scrapQty')} />
        </Field>
        <Field label={t('Làm lại')}>
          <Input type="number" min={0} value={f.reworkQty} onChange={num('reworkQty')} />
        </Field>
        <Field label={t('Máy')}>
          <Select value={machineId} onChange={(e) => setF({ ...f, machineId: e.target.value })}>
            <option value="">{t('Không dùng máy')}</option>
            {mine.map((x) => (
              <option key={x.id} value={x.id}>
                {x.code} · {x.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Giờ máy (phút)')}>
          <Input type="number" min={0} disabled={!machineId} value={f.machineMin} onChange={num('machineMin')} />
        </Field>
        <Field label={t('Giờ công (phút)')}>
          <Input type="number" min={0} value={f.laborMin} onChange={num('laborMin')} />
        </Field>
        {needReason && (
          <Field label={t('Lý do lỗi / làm lại')} className="sm:col-span-3">
            <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
          </Field>
        )}
        <Field label={t('Ghi chú')} className="sm:col-span-3">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
      {over && <p className="mt-2 text-sm text-red-600">{t('Đạt + lỗi vượt số đang chờ ở công đoạn')}</p>}
    </Modal>
  );
}

function IssueModal({ wo, onClose, onDone }: { wo: WoDto; onClose: () => void; onDone: (m: string) => void }) {
  const [key] = useState(newKey);
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(wo.materials.map((m) => [m.itemId, String(Math.max(0, m.requiredMilli - m.issuedMilli) / 1000)])));
  const [reason, setReason] = useState('');
  const lines = wo.materials.map((m) => ({ itemId: m.itemId, qtyMilli: toMilli(qty[m.itemId] ?? '0') })).filter((l) => l.qtyMilli > 0);
  const over = wo.materials.some((m) => m.issuedMilli + toMilli(qty[m.itemId] ?? '0') > m.requiredMilli);
  const m = useMutation({
    mutationFn: () => api.post(`/work-orders/${wo.id}/issue`, { clientKey: key, lines, reason }),
    onSuccess: () => onDone(t('Đã cấp vật tư')),
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Cấp vật tư cho {c}', { c: wo.code })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={!lines.length || (over && !reason.trim())} onClick={() => m.mutate()}>
            {t('Cấp vật tư')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-600">{t('Lấy từ lô hết hạn trước, rồi lô nhập trước; bỏ qua lô đã hết hạn. Cấp vượt định mức phải ghi lý do.')}</p>
      <div className="space-y-2">
        {wo.materials.map((x) => (
          <div key={x.itemId} className="grid grid-cols-[1fr_8rem] items-center gap-2 text-sm">
            <div>
              {x.name}
              <div className="text-xs text-slate-500">
                {t('cần {a} · đã cấp {b} · tồn {c}', { a: fmtMilli(x.requiredMilli), b: fmtMilli(x.issuedMilli), c: fmtMilli(x.stockMilli) })} {x.unit}
              </div>
            </div>
            <Input inputMode="decimal" value={qty[x.itemId] ?? ''} onChange={(e) => setQty({ ...qty, [x.itemId]: e.target.value })} aria-label={x.name} />
          </div>
        ))}
      </div>
      {over && (
        <Field label={t('Lý do cấp vượt định mức')} className="mt-3">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
    </Modal>
  );
}

function ReturnModal({ wo, onClose, onDone }: { wo: WoDto; onClose: () => void; onDone: (m: string) => void }) {
  const [key] = useState(newKey);
  const lots = wo.materials.flatMap((m) => m.lots.map((l) => ({ ...l, name: m.name, unit: m.unit })));
  const [qty, setQty] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const lines = lots.map((l) => ({ lotId: l.lotId, qtyMilli: toMilli(qty[l.lotId] ?? '0') })).filter((l) => l.qtyMilli > 0);
  const m = useMutation({
    mutationFn: () => api.post(`/work-orders/${wo.id}/return`, { clientKey: key, lines, reason }),
    onSuccess: () => onDone(t('Đã trả vật tư về kho')),
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Trả vật tư thừa về kho')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={!lines.length} onClick={() => m.mutate()}>
            {t('Trả về kho')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-600">{t('Trả về đúng lô đã cấp, không quá số đang nằm ở lệnh.')}</p>
      <div className="space-y-2">
        {lots.map((l) => (
          <div key={l.lotId} className="grid grid-cols-[1fr_8rem] items-center gap-2 text-sm">
            <div>
              {l.name} · {l.lotCode}
              <div className="text-xs text-slate-500">{t('đang ở lệnh {q} {u}', { q: fmtMilli(l.qtyMilli), u: l.unit })}</div>
            </div>
            <Input inputMode="decimal" placeholder="0" value={qty[l.lotId] ?? ''} onChange={(e) => setQty({ ...qty, [l.lotId]: e.target.value })} aria-label={l.lotCode} />
          </div>
        ))}
      </div>
      <Field label={t('Ghi chú')} className="mt-3">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Modal>
  );
}

function ReceiveModal({ wo, onClose, onDone }: { wo: WoDto; onClose: () => void; onDone: (m: string) => void }) {
  const [key] = useState(newKey);
  const ready = (wo.ops[wo.ops.length - 1]?.goodQty ?? 0) - wo.receivedQty;
  const [qty, setQty] = useState(ready);
  const m = useMutation({
    mutationFn: () => api.post(`/work-orders/${wo.id}/receive`, { clientKey: key, qty }),
    onSuccess: () => onDone(t('Đã nhập kho {n} {u}', { n: fmtNum(qty), u: wo.unit })),
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Nhập kho {n}', { n: wo.itemName })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={qty < 1 || qty > ready} onClick={() => m.mutate()}>
            {t('Nhập kho')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-600">{t('Tạo một lô mới theo giá định mức; quyết toán sẽ cập nhật giá thành thực tế. Có thể nhập: {n}.', { n: fmtNum(ready) })}</p>
      <Field label={t('Số lượng')}>
        <Input type="number" min={1} max={ready} autoFocus value={qty} onChange={(e) => setQty(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
      </Field>
    </Modal>
  );
}
