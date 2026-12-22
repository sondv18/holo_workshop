// SPDX-License-Identifier: GPL-3.0-or-later
// Ca thu tiền & đối soát cuối ca: mở ca với tiền đầu ca; trong ca xem tiền mặt dự kiến (đầu ca + thu − hoàn),
// chuyển khoản / QR / thẻ, số khoản thu, phiếu giao; đóng ca với tiền đếm thực tế và chênh lệch.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ShiftDto } from '@workshop/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtMinus, fmtNum, fmtVnd } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { Button, Card, Empty, Field, Input, Loading, PageHeader } from '../components/ui.tsx';
import { L, Table, Td } from '../components/ws.tsx';

export default function Shift() {
  const qc = useQueryClient();
  const cur = useQuery({ queryKey: ['shift', 'current'], queryFn: () => api.get<{ shift: ShiftDto | null }>('/shifts/current'), refetchInterval: 30_000 });
  const hist = useQuery({ queryKey: ['shift', 'list'], queryFn: () => api.get<ShiftDto[]>('/shifts') });
  const [opening, setOpening] = useState(0);
  const [counted, setCounted] = useState<number | ''>('');
  const [note, setNote] = useState('');
  const refresh = () => void qc.invalidateQueries({ queryKey: ['shift'] });
  const open = useMutation({
    mutationFn: () => api.post('/shifts/open', { openingCash: opening }),
    onSuccess: () => {
      refresh();
      toast(t('Đã mở ca'));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const close = useMutation({
    mutationFn: () => api.post<ShiftDto>('/shifts/close', { countedCash: Number(counted) || 0, note }),
    onSuccess: (s) => {
      setCounted('');
      setNote('');
      refresh();
      toast(t('Đã đóng ca · chênh lệch {v}', { v: fmtVnd(s.diff ?? 0) }));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  if (cur.isLoading) return <Loading />;
  const s = cur.data?.shift;
  const sum = s?.summary;
  const closed = (hist.data ?? []).filter((x) => x.status === 'closed');
  return (
    <div className="space-y-4">
      <PageHeader title={t('Ca thu tiền')} subtitle={s ? `${s.code} · ${t('mở lúc')} ${fmtDateTime(s.openedAt)} · ${s.openedBy}` : t('Chưa mở ca')} />
      {!s ? (
        <Card title={t('Mở ca')} tour="shift-open">
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t('Tiền mặt đầu ca')}>
              <Input type="number" min={0} value={opening || ''} onChange={(e) => setOpening(Math.max(0, Math.round(Number(e.target.value))))} />
            </Field>
            <Button loading={open.isPending} onClick={() => open.mutate()}>
              {t('Mở ca')}
            </Button>
          </div>
        </Card>
      ) : (
        sum && (
          <div className="grid items-start gap-4 lg:grid-cols-2" data-tour="shift-current">
            <Card title={t('Trong ca')}>
              <L a={t('Tiền mặt đầu ca')} b={fmtVnd(s.openingCash)} />
              <L a={t('Thu tiền mặt')} b={fmtVnd(sum.cashIn)} />
              <L a={t('Hoàn tiền mặt')} b={fmtMinus(sum.cashRefund)} />
              <L a={t('Tiền mặt dự kiến trong két')} b={fmtVnd(sum.expectedCash)} big />
              <L a={t('Chuyển khoản')} b={fmtVnd(sum.transfer)} />
              <L a={t('Quét QR')} b={fmtVnd(sum.qr)} />
              <L a={t('Thẻ')} b={fmtVnd(sum.card)} />
              <L a={t('Số khoản thu · hoàn · phiếu giao')} b={`${fmtNum(sum.receipts)} · ${fmtNum(sum.refunds)} · ${fmtNum(sum.deliveries)}`} />
            </Card>
            <Card title={t('Đóng ca')}>
              <div className="space-y-2">
                <Field label={t('Tiền mặt đếm thực tế')}>
                  <Input type="number" min={0} value={counted} onChange={(e) => setCounted(e.target.value === '' ? '' : Math.max(0, Math.round(Number(e.target.value))))} />
                </Field>
                {counted !== '' && <L a={t('Chênh lệch')} b={fmtVnd(Number(counted) - sum.expectedCash)} big tone={Number(counted) - sum.expectedCash < 0 ? 'text-red-600' : ''} />}
                <Field label={t('Ghi chú')}>
                  <Input value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
                <Button disabled={counted === ''} loading={close.isPending} onClick={() => close.mutate()}>
                  {t('Đóng ca')}
                </Button>
              </div>
            </Card>
          </div>
        )
      )}
      <Card title={t('Các ca trước')} flush tour="shift-history">
        {!hist.data ? (
          <Loading />
        ) : closed.length === 0 ? (
          <Empty title={t('Chưa có ca nào đóng')} />
        ) : (
          <Table head={[t('Ca'), t('Mở'), t('Đóng'), t('Dự kiến'), t('Thực đếm'), t('Chênh lệch'), t('Ghi chú')]} right={[3, 4, 5]}>
            {closed.map((x) => (
              <tr key={x.id}>
                <Td>{x.code}</Td>
                <Td className="text-slate-500">
                  {fmtDateTime(x.openedAt)} · {x.openedBy}
                </Td>
                <Td className="text-slate-500">
                  {fmtDateTime(x.closedAt)} · {x.closedBy}
                </Td>
                <Td r>{fmtVnd(x.expectedCash ?? 0)}</Td>
                <Td r>{fmtVnd(x.countedCash ?? 0)}</Td>
                <Td r className={(x.diff ?? 0) < 0 ? 'font-semibold text-red-600' : 'font-semibold'}>
                  {fmtVnd(x.diff ?? 0)}
                </Td>
                <Td className="text-xs">{x.note}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
