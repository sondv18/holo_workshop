// SPDX-License-Identifier: GPL-3.0-or-later
// Nhật ký thao tác: hủy, sửa, giảm giá, thu – hoàn tiền, kho, sản xuất… kèm người làm, giờ, lý do. Xuất Excel.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AUDIT_KIND_LABELS, AUDIT_LABELS, type AuditRowDto } from '@workshop/shared';
import { Download } from 'lucide-react';
import { api, download, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, todayIso } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { Button, Card, Empty, Field, Input, Loading, PageHeader, Select } from '../components/ui.tsx';
import { Table, Td } from '../components/ws.tsx';

export default function Audit() {
  const [f, setF] = useState({ from: todayIso(), to: todayIso(), kind: 'all' });
  const qs = new URLSearchParams(f).toString();
  const q = useQuery({ queryKey: ['audit', qs], queryFn: () => api.get<AuditRowDto[]>(`/audit?${qs}`) });
  const list = q.data ?? [];
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Nhật ký thao tác')}
        subtitle={t('Mọi lần sửa, hủy, giảm giá, thu và hoàn tiền đều ghi người làm và lý do')}
        actions={
          <Button size="sm" variant="outline" onClick={() => download(`/audit/export?${qs}`, 'nhat-ky-thao-tac.xlsx').catch((e) => toast(errMsg(e), 'error'))}>
            <Download size={16} /> {t('Xuất Excel')}
          </Button>
        }
      />
      <Card>
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label={t('Từ ngày')}>
            <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
          </Field>
          <Field label={t('Đến ngày')}>
            <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
          </Field>
          <Field label={t('Loại')}>
            <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
              {Object.entries(AUDIT_KIND_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {t(l)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>
      {q.isLoading ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty title={t('Không có thao tác nào')} />
      ) : (
        <Card flush>
          <Table head={[t('Giờ'), t('Thao tác'), t('Người làm'), t('Lý do'), t('Chi tiết')]}>
            {list.map((r) => (
              <tr key={r.id}>
                <Td className="whitespace-nowrap text-slate-500">{fmtDateTime(r.createdAt)}</Td>
                <Td className="font-medium">{AUDIT_LABELS[r.action] ? t(AUDIT_LABELS[r.action]!) : r.action}</Td>
                <Td>{r.user}</Td>
                <Td>{r.reason}</Td>
                <Td className="max-w-md truncate text-xs text-slate-500">
                  <span title={r.detail}>{r.detail}</span>
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </div>
  );
}
