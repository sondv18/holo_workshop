// SPDX-License-Identifier: GPL-3.0-or-later
// Công đoạn & máy: thứ tự công đoạn, đơn giá giờ công, công đoạn kiểm tra chất lượng, năng lực / ngày;
// máy gắn với công đoạn: số giờ chạy / ngày (năng lực), chi phí giờ máy, trạng thái bảo trì.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { MACHINE_STATUSES, MACHINE_STATUS_LABELS, type MachineDto, type MachineStatus, type StageDto } from '@workshop/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtNum, fmtVnd } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Switch } from '../components/ui.tsx';
import { Table, Td } from '../components/ws.tsx';

export default function Stages() {
  const can = useApp((s) => s.can);
  const stages = useQuery({ queryKey: ['stages'], queryFn: () => api.get<StageDto[]>('/stages') });
  const machines = useQuery({ queryKey: ['machines'], queryFn: () => api.get<MachineDto[]>('/machines') });
  const [st, setSt] = useState<StageDto | null | 'new'>(null);
  const [mc, setMc] = useState<MachineDto | null | 'new'>(null);
  const edit = can('catalog.manage');
  return (
    <div className="space-y-4">
      <PageHeader title={t('Công đoạn & máy')} subtitle={t('Năng lực công đoạn = tổng giờ chạy / ngày của máy đang dùng; không có máy thì theo năng lực khai tay')} />
      <Card
        title={t('Công đoạn')}
        flush
        tour="stages-list"
        actions={
          edit && (
            <Button size="sm" onClick={() => setSt('new')}>
              <Plus size={14} /> {t('Công đoạn mới')}
            </Button>
          )
        }
      >
        {stages.isLoading ? (
          <Loading />
        ) : !stages.data?.length ? (
          <Empty title={t('Chưa có công đoạn')} />
        ) : (
          <Table head={[t('Thứ tự'), t('Mã'), t('Tên'), t('Giờ công (đ/giờ)'), t('Máy'), t('Giờ máy bình quân (đ/giờ)'), t('Năng lực / ngày (phút)'), '']} right={[3, 4, 5, 6]}>
            {stages.data.map((s) => (
              <tr key={s.id} className={s.active ? '' : 'opacity-50'}>
                <Td>{s.sort}</Td>
                <Td className="font-medium">{s.code}</Td>
                <Td>
                  {s.name} {s.isQc && <Badge color="violet">{t('Kiểm tra chất lượng')}</Badge>}
                </Td>
                <Td r>{fmtVnd(s.laborRate)}</Td>
                <Td r>{fmtNum(s.machines)}</Td>
                <Td r>{fmtVnd(s.machineRate)}</Td>
                <Td r>{fmtNum(s.capacityMinPerDay)}</Td>
                <Td className="text-right">
                  {edit && (
                    <Button size="xs" variant="ghost" onClick={() => setSt(s)} aria-label={t('Sửa')}>
                      <Pencil size={14} />
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <Card
        title={t('Máy')}
        flush
        tour="machines-list"
        actions={
          edit && (
            <Button size="sm" disabled={!stages.data?.length} onClick={() => setMc('new')}>
              <Plus size={14} /> {t('Máy mới')}
            </Button>
          )
        }
      >
        {machines.isLoading ? (
          <Loading />
        ) : !machines.data?.length ? (
          <Empty title={t('Chưa có máy')} />
        ) : (
          <Table head={[t('Mã'), t('Tên máy'), t('Công đoạn'), t('Giờ chạy / ngày'), t('Chi phí giờ máy'), t('Trạng thái'), '']} right={[3, 4]}>
            {machines.data.map((m) => (
              <tr key={m.id}>
                <Td className="font-medium">{m.code}</Td>
                <Td>
                  {m.name}
                  {m.note && <div className="text-xs text-slate-500">{m.note}</div>}
                </Td>
                <Td>{m.stageName}</Td>
                <Td r>{fmtNum(m.hoursPerDay)}</Td>
                <Td r>{fmtVnd(m.ratePerHour)}</Td>
                <Td>
                  <Badge color={m.status === 'active' ? 'emerald' : m.status === 'maintenance' ? 'amber' : 'slate'}>{t(MACHINE_STATUS_LABELS[m.status])}</Badge>
                </Td>
                <Td className="text-right">
                  {edit && (
                    <Button size="xs" variant="ghost" onClick={() => setMc(m)} aria-label={t('Sửa')}>
                      <Pencil size={14} />
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {st && <StageForm s={st === 'new' ? null : st} onClose={() => setSt(null)} />}
      {mc && <MachineForm m={mc === 'new' ? null : mc} stages={stages.data ?? []} onClose={() => setMc(null)} />}
    </div>
  );
}

function useSave(close: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['stages'] });
      void qc.invalidateQueries({ queryKey: ['machines'] });
      toast(t('Đã lưu'));
      close();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
}

function StageForm({ s, onClose }: { s: StageDto | null; onClose: () => void }) {
  const [f, setF] = useState({ code: s?.code ?? '', name: s?.name ?? '', sort: s?.sort ?? 10, laborRate: s?.laborRate ?? 0, isQc: s?.isQc ?? false, manualCapacityMin: s?.manualCapacityMin ?? 0, active: s?.active ?? true });
  const m = useSave(onClose);
  const n = (k: 'sort' | 'laborRate' | 'manualCapacityMin') => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) });
  return (
    <Modal
      open
      onClose={onClose}
      title={s ? t('Sửa {n}', { n: s.name }) : t('Công đoạn mới')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} onClick={() => m.mutate(() => (s ? api.put(`/stages/${s.id}`, f) : api.post('/stages', f)))}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Mã')}>
          <Input autoFocus value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
        </Field>
        <Field label={t('Thứ tự')}>
          <Input type="number" min={0} value={f.sort} onChange={n('sort')} />
        </Field>
        <Field label={t('Tên công đoạn')} className="sm:col-span-2">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t('Đơn giá giờ công (đ/giờ)')}>
          <Input type="number" min={0} value={f.laborRate || ''} onChange={n('laborRate')} />
        </Field>
        <Field label={t('Năng lực khi không có máy (phút / ngày)')}>
          <Input type="number" min={0} value={f.manualCapacityMin || ''} onChange={n('manualCapacityMin')} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={f.isQc} onChange={(v) => setF({ ...f, isQc: v })} label={t('Công đoạn kiểm tra chất lượng (cần quyền kiểm tra)')} />
          <span>{t('Công đoạn kiểm tra chất lượng (cần quyền kiểm tra)')}</span>
        </label>
        <Switch checked={f.active} onChange={(v) => setF({ ...f, active: v })} label={t('Đang dùng')} />
      </div>
    </Modal>
  );
}

function MachineForm({ m: x, stages, onClose }: { m: MachineDto | null; stages: StageDto[]; onClose: () => void }) {
  const [f, setF] = useState({ code: x?.code ?? '', name: x?.name ?? '', stageId: x?.stageId ?? stages[0]?.id ?? '', hoursPerDay: x?.hoursPerDay ?? 8, ratePerHour: x?.ratePerHour ?? 0, status: x?.status ?? ('active' as MachineStatus), note: x?.note ?? '' });
  const m = useSave(onClose);
  return (
    <Modal
      open
      onClose={onClose}
      title={x ? t('Sửa {n}', { n: x.name }) : t('Máy mới')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} onClick={() => m.mutate(() => (x ? api.put(`/machines/${x.id}`, f) : api.post('/machines', f)))}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Mã máy')}>
          <Input autoFocus value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
        </Field>
        <Field label={t('Công đoạn')}>
          <Select value={f.stageId} onChange={(e) => setF({ ...f, stageId: e.target.value })}>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Tên máy')} className="sm:col-span-2">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t('Giờ chạy / ngày')}>
          <Input type="number" min={0} max={24} value={f.hoursPerDay} onChange={(e) => setF({ ...f, hoursPerDay: Math.min(24, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
        </Field>
        <Field label={t('Chi phí giờ máy (đ/giờ)')}>
          <Input type="number" min={0} value={f.ratePerHour || ''} onChange={(e) => setF({ ...f, ratePerHour: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
        </Field>
        <Field label={t('Trạng thái')}>
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as MachineStatus })}>
            {MACHINE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(MACHINE_STATUS_LABELS[s])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
