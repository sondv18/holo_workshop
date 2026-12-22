// SPDX-License-Identifier: GPL-3.0-or-later
// Chi tiết đơn hàng: xác nhận → lập lệnh sản xuất cho phần thiếu → giao hàng (lấy lô thành phẩm cũ trước)
// → thu tiền / hoàn tiền; sửa / hủy bắt buộc lý do. In phiếu giao hàng.
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Factory, Pencil, Printer, Truck, Wallet, XCircle } from 'lucide-react';
import { PAY_METHODS, PAY_METHOD_LABELS, SO_EVENT_LABELS, type PayMethod, type SoDto } from '@workshop/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtMilli, fmtNum, fmtVnd } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { printUrl } from '../lib/print.ts';
import { toast, useApp } from '../lib/store.ts';
import { Button, Card, Field, Input, Loading, Modal, PageHeader, Select } from '../components/ui.tsx';
import { L, LateBadge, ReasonModal, SoBadge, Table, Td, WoBadge } from '../components/ws.tsx';
import { SoForm } from './SalesOrders.tsx';

export default function SalesOrderDetail() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const q = useQuery({ queryKey: ['sales-order', id], queryFn: () => api.get<SoDto>(`/sales-orders/${id}`) });
  const [dlg, setDlg] = useState<'' | 'edit' | 'cancel' | 'pay' | 'refund' | 'deliver'>('');
  const done = (msg: string) => {
    void qc.invalidateQueries({ queryKey: ['sales-order', id] });
    void qc.invalidateQueries({ queryKey: ['sales-orders'] });
    toast(msg);
    setDlg('');
  };
  const act = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onError: (e) => toast(errMsg(e), 'error'),
  });
  if (q.isLoading || !q.data) return <Loading />;
  const so = q.data;
  const open = so.status === 'new' || so.status === 'confirmed';
  const shortage = so.lines.some((l) => l.qty - l.deliveredQty - l.plannedQty - Math.floor(l.stockMilli / 1000) > 0);
  return (
    <div className="space-y-4">
      <PageHeader
        back={<Link to="/sales-orders">← {t('Đơn hàng')}</Link>}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {so.code} <SoBadge s={so.status} /> {so.late && <LateBadge />}
          </span>
        }
        subtitle={`${so.customerName}${so.customerPhone ? ` · ${so.customerPhone}` : ''} · ${t('hẹn giao')} ${fmtDateTime(so.dueAt)}`}
        actions={
          <div className="flex flex-wrap gap-2" data-tour="so-actions">
            {so.status === 'new' && can('order.edit') && (
              <Button size="sm" loading={act.isPending} onClick={() => act.mutate(() => api.post(`/sales-orders/${id}/confirm`).then(() => done(t('Đã xác nhận đơn'))))}>
                <CheckCircle2 size={16} /> {t('Xác nhận đơn')}
              </Button>
            )}
            {so.status === 'confirmed' && can('production.plan') && (
              <Button
                size="sm"
                variant={shortage ? 'primary' : 'outline'}
                loading={act.isPending}
                onClick={() =>
                  act.mutate(() =>
                    api.post<{ created: string[] }>(`/sales-orders/${id}/plan`, { clientKey: newKey() }).then((r) => done(r.created.length ? t('Đã lập {n} lệnh sản xuất', { n: r.created.length }) : t('Không thiếu hàng, không cần lập lệnh'))),
                  )
                }
              >
                <Factory size={16} /> {t('Lập lệnh cho phần thiếu')}
              </Button>
            )}
            {so.status === 'confirmed' && can('order.deliver') && (
              <Button size="sm" variant="outline" onClick={() => setDlg('deliver')}>
                <Truck size={16} /> {t('Giao hàng')}
              </Button>
            )}
            {so.status !== 'cancelled' && can('payment.process') && so.due > 0 && (
              <Button size="sm" variant="outline" onClick={() => setDlg('pay')}>
                <Wallet size={16} /> {t('Thu tiền')}
              </Button>
            )}
            {can('payment.refund') && so.paid > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setDlg('refund')}>
                {t('Hoàn tiền')}
              </Button>
            )}
            {open && can('order.edit') && so.deliveries.length === 0 && (
              <Button size="sm" variant="ghost" onClick={() => setDlg('edit')}>
                <Pencil size={16} /> {t('Sửa')}
              </Button>
            )}
            {open && can('order.cancel') && so.deliveries.length === 0 && (
              <Button size="sm" variant="ghost" onClick={() => setDlg('cancel')}>
                <XCircle size={16} /> {t('Hủy đơn')}
              </Button>
            )}
          </div>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={t('Sản phẩm')} flush tour="so-lines">
            <Table head={[t('Sản phẩm'), t('Đặt'), t('Đã giao'), t('Tồn kho'), t('Đang làm'), t('Đơn giá'), t('Thành tiền')]} right={[1, 2, 3, 4, 5, 6]}>
              {so.lines.map((l) => (
                <tr key={l.id}>
                  <Td>
                    {l.name}
                    {!l.hasBom && <div className="text-xs text-amber-700">{t('Chưa có định mức đang áp dụng')}</div>}
                  </Td>
                  <Td r>
                    {fmtNum(l.qty)} <span className="text-slate-400">{l.unit}</span>
                  </Td>
                  <Td r>{fmtNum(l.deliveredQty)}</Td>
                  <Td r>{fmtMilli(l.stockMilli)}</Td>
                  <Td r>
                    {fmtNum(l.plannedQty)}
                    {l.producedQty > 0 && <div className="text-xs text-slate-500">{t('đã nhập {n}', { n: fmtNum(l.producedQty) })}</div>}
                  </Td>
                  <Td r>{fmtVnd(l.unitPrice)}</Td>
                  <Td r>{fmtVnd(l.amount)}</Td>
                </tr>
              ))}
            </Table>
          </Card>
          {so.workOrders.length > 0 && (
            <Card title={t('Lệnh sản xuất của đơn')} flush>
              <Table head={[t('Lệnh'), t('Sản phẩm'), t('Số lượng'), t('Đã nhập kho'), t('Công đoạn'), t('Trạng thái')]} right={[2, 3]}>
                {so.workOrders.map((w) => (
                  <tr key={w.id}>
                    <Td className="font-medium text-brand-700">
                      <Link to={`/work-orders/${w.id}`}>{w.code}</Link>
                    </Td>
                    <Td>{w.itemName}</Td>
                    <Td r>{fmtNum(w.qty)}</Td>
                    <Td r>{fmtNum(w.receivedQty)}</Td>
                    <Td>{w.currentStage}</Td>
                    <Td>
                      <WoBadge s={w.status} />
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
          {so.deliveries.length > 0 && (
            <Card title={t('Phiếu giao hàng')} flush>
              <Table head={[t('Phiếu'), t('Lúc'), t('Hàng · lô'), t('Giá trị'), '']} right={[3]}>
                {so.deliveries.map((d) => (
                  <tr key={d.id}>
                    <Td className="font-medium">{d.code}</Td>
                    <Td className="whitespace-nowrap text-slate-500">
                      {fmtDateTime(d.createdAt)} · {d.user}
                    </Td>
                    <Td className="text-xs">
                      {d.lines.map((x) => (
                        <div key={x.name}>
                          {x.name} × {fmtNum(x.qty)} · {x.lots.map((lt) => lt.code).join(', ')}
                        </div>
                      ))}
                    </Td>
                    <Td r>{fmtVnd(d.amount)}</Td>
                    <Td>
                      <Button size="xs" variant="ghost" onClick={() => void printUrl(`/print/delivery/${d.id}`)} title={t('In phiếu giao')}>
                        <Printer size={14} />
                      </Button>
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </div>
        <div className="space-y-4">
          <Card title={t('Tiền')} tour="so-money">
            <L a={t('Tạm tính')} b={fmtVnd(so.subtotal)} />
            {so.discount > 0 && <L a={`${t('Giảm giá')}${so.discountReason ? ` (${so.discountReason})` : ''}`} b={`−${fmtVnd(so.discount)}`} />}
            <L a={t('Phải trả')} b={fmtVnd(so.total)} big />
            <L a={t('Đã thu')} b={fmtVnd(so.paid)} tone="text-emerald-600" />
            <L a={t('Còn nợ')} b={fmtVnd(so.due)} big tone={so.due > 0 ? 'text-red-600' : ''} />
            {can('cost.view') && so.cogs > 0 && <L a={t('Giá vốn hàng đã giao')} b={fmtVnd(so.cogs)} />}
            {so.payments.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-slate-600">
                {so.payments.map((p) => (
                  <li key={p.id} className="flex justify-between gap-2">
                    <span>
                      {fmtDateTime(p.createdAt)} · {t(PAY_METHOD_LABELS[p.method as PayMethod] ?? p.method)}
                      {p.reason ? ` · ${p.reason}` : ''}
                    </span>
                    <span className={p.kind === 'refund' ? 'text-red-600' : ''}>{p.kind === 'refund' ? `−${fmtVnd(p.amount)}` : fmtVnd(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={t('Thông tin')}>
            {so.address && <L a={t('Địa chỉ giao')} b={so.address} />}
            {so.note && <L a={t('Ghi chú')} b={so.note} />}
            <L a={t('Người lập')} b={`${so.createdBy} · ${fmtDateTime(so.createdAt)}`} />
            {so.cancelReason && <L a={t('Lý do hủy')} b={so.cancelReason} tone="text-red-600" />}
            {so.events.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-slate-500">
                {so.events.map((e, i) => (
                  <li key={i}>
                    {fmtDateTime(e.createdAt)} · {e.user} · {t(SO_EVENT_LABELS[e.action] ?? e.action)}
                    {e.detail && !e.detail.startsWith('plan:') ? ` · ${e.detail}` : ''}
                    {e.reason ? ` · ${e.reason}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      {dlg === 'edit' && <SoForm so={so} onClose={() => setDlg('')} onSaved={() => done(t('Đã lưu'))} />}
      {dlg === 'cancel' && (
        <ReasonModal
          title={t('Hủy đơn {c}', { c: so.code })}
          label={t('Lý do hủy')}
          confirm={t('Hủy đơn')}
          danger
          busy={act.isPending}
          onClose={() => setDlg('')}
          onOk={(reason) => act.mutate(() => api.post(`/sales-orders/${id}/cancel`, { reason }).then(() => done(t('Đã hủy đơn'))))}
        >
          <p className="mb-3 text-sm text-slate-600">{t('Lệnh sản xuất của đơn còn ở trạng thái kế hoạch sẽ hủy theo. Đơn đã thu tiền phải hoàn tiền trước.')}</p>
        </ReasonModal>
      )}
      {(dlg === 'pay' || dlg === 'refund') && <PayModal so={so} refund={dlg === 'refund'} onClose={() => setDlg('')} onDone={done} />}
      {dlg === 'deliver' && <DeliverModal so={so} onClose={() => setDlg('')} onDone={done} />}
    </div>
  );
}

function PayModal({ so, refund, onClose, onDone }: { so: SoDto; refund: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [key] = useState(newKey);
  const [f, setF] = useState({ method: 'cash' as PayMethod, amount: refund ? 0 : so.due, ref: '', reason: '' });
  const m = useMutation({
    mutationFn: () => api.post(`/sales-orders/${so.id}/payments`, { clientKey: key, kind: refund ? 'refund' : 'payment', ...f }),
    onSuccess: () => onDone(refund ? t('Đã hoàn tiền') : t('Đã thu {v}', { v: fmtVnd(f.amount) })),
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={refund ? t('Hoàn tiền') : t('Thu tiền')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button variant={refund ? 'danger' : 'primary'} loading={m.isPending} disabled={f.amount <= 0 || (refund && !f.reason.trim())} onClick={() => m.mutate()}>
            {refund ? t('Hoàn tiền') : t('Thu tiền')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">{refund ? t('Đã thu {v}', { v: fmtVnd(so.paid) }) : t('Còn nợ {v}', { v: fmtVnd(so.due) })}</p>
        <Field label={t('Hình thức')}>
          <Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as PayMethod })}>
            {PAY_METHODS.map((p) => (
              <option key={p} value={p}>
                {t(PAY_METHOD_LABELS[p])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Số tiền')}>
          <Input type="number" min={0} autoFocus value={f.amount || ''} onChange={(e) => setF({ ...f, amount: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
        </Field>
        <Field label={t('Mã giao dịch / ghi chú')}>
          <Input value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} />
        </Field>
        {refund && (
          <Field label={t('Lý do hoàn')}>
            <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function DeliverModal({ so, onClose, onDone }: { so: SoDto; onClose: () => void; onDone: (m: string) => void }) {
  const [key] = useState(newKey);
  const left = so.lines.filter((l) => l.qty > l.deliveredQty);
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(left.map((l) => [l.id, Math.min(l.qty - l.deliveredQty, Math.floor(l.stockMilli / 1000))])));
  const [receiver, setReceiver] = useState('');
  const m = useMutation({
    mutationFn: () =>
      api.post<{ delivery: { id: string; code: string } }>(`/sales-orders/${so.id}/deliver`, {
        clientKey: key,
        receiver,
        lines: Object.entries(qty)
          .filter(([, n]) => n > 0)
          .map(([lineId, n]) => ({ lineId, qty: n })),
      }),
    onSuccess: (r) => {
      onDone(t('Đã lập phiếu giao {c}', { c: r.delivery.code }));
      void printUrl(`/print/delivery/${r.delivery.id}`);
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Giao hàng')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={!Object.values(qty).some((n) => n > 0)} onClick={() => m.mutate()}>
            {t('Giao và in phiếu')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">{t('Hàng lấy từ lô thành phẩm nhập trước. Không giao quá số còn phải giao và số đang có trong kho.')}</p>
        {left.map((l) => (
          <Field key={l.id} label={`${l.name} · ${t('còn phải giao {n}', { n: fmtNum(l.qty - l.deliveredQty) })} · ${t('tồn {n}', { n: fmtMilli(l.stockMilli) })}`}>
            <Input type="number" min={0} max={l.qty - l.deliveredQty} value={qty[l.id] ?? 0} onChange={(e) => setQty({ ...qty, [l.id]: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
          </Field>
        ))}
        <Field label={t('Người nhận')}>
          <Input value={receiver} onChange={(e) => setReceiver(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
