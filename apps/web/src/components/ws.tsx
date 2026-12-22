// SPDX-License-Identifier: GPL-3.0-or-later
// Thành phần dùng chung cho các màn xưởng: nhãn trạng thái, hộp nhập lý do, số lượng theo đơn vị.
import { useState, type ReactNode } from 'react';
import {
  BOM_STATUS_LABELS,
  ITEM_KIND_LABELS,
  SO_STATUS_LABELS,
  WO_STATUS_LABELS,
  type BomStatus,
  type ItemKind,
  type SoStatus,
  type WoStatus,
} from '@workshop/shared';
import { t } from '../lib/i18n.ts';
import { fmtMilli, fmtNum } from '../lib/format.ts';
import { Badge, Button, Field, Input, Modal } from './ui.tsx';

const WO_COLOR: Record<WoStatus, string> = { planned: 'slate', released: 'sky', in_progress: 'amber', closed: 'emerald', cancelled: 'red' };
export const WoBadge = ({ s }: { s: WoStatus }) => <Badge color={WO_COLOR[s]}>{t(WO_STATUS_LABELS[s])}</Badge>;
const SO_COLOR: Record<SoStatus, string> = { new: 'amber', confirmed: 'sky', delivered: 'emerald', cancelled: 'red' };
export const SoBadge = ({ s }: { s: SoStatus }) => <Badge color={SO_COLOR[s]}>{t(SO_STATUS_LABELS[s])}</Badge>;
const BOM_COLOR: Record<BomStatus, string> = { draft: 'amber', active: 'emerald', archived: 'slate' };
export const BomBadge = ({ s }: { s: BomStatus }) => <Badge color={BOM_COLOR[s]}>{t(BOM_STATUS_LABELS[s])}</Badge>;
const KIND_COLOR: Record<ItemKind, string> = { material: 'slate', semi: 'violet', finished: 'teal' };
export const KindBadge = ({ k }: { k: ItemKind }) => <Badge color={KIND_COLOR[k]}>{t(ITEM_KIND_LABELS[k])}</Badge>;
export const LateBadge = () => <Badge color="red">{t('Trễ')}</Badge>;

/** Số lượng kho (milli) kèm đơn vị: 1500 kg → 1,5 kg. */
export const Q = ({ m, unit }: { m: number; unit: string }) => (
  <span className="tabular-nums">
    {fmtMilli(m)} <span className="text-slate-400">{unit}</span>
  </span>
);
/** Số lượng sản phẩm (đơn vị nguyên). */
export const N = ({ n, unit }: { n: number; unit?: string }) => (
  <span className="tabular-nums">
    {fmtNum(n)}
    {unit ? <span className="text-slate-400"> {unit}</span> : null}
  </span>
);

/** Thanh tiến độ 0..100. */
export const Progress = ({ v }: { v: number }) => (
  <div className="h-1.5 w-full min-w-16 overflow-hidden rounded-full bg-slate-200">
    <div className={v >= 100 ? 'h-full bg-emerald-500' : 'h-full bg-brand-500'} style={{ width: `${Math.max(0, Math.min(100, v))}%` }} />
  </div>
);

/** Hộp nhập lý do trước một thao tác phải ghi lý do (hủy, sửa, hoàn tiền…). */
export function ReasonModal({
  title,
  label,
  confirm,
  danger,
  busy,
  onClose,
  onOk,
  children,
}: {
  title: string;
  label?: string;
  confirm?: string;
  danger?: boolean;
  busy?: boolean;
  onClose: () => void;
  onOk: (reason: string) => void;
  children?: ReactNode;
}) {
  const [reason, setReason] = useState('');
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={busy} disabled={!reason.trim()} onClick={() => onOk(reason.trim())}>
            {confirm ?? t('Xác nhận')}
          </Button>
        </>
      }
    >
      {children}
      <Field label={label ?? t('Lý do')}>
        <Input autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && reason.trim() && onOk(reason.trim())} />
      </Field>
    </Modal>
  );
}

/** Ô một dòng "nhãn — giá trị" trong thẻ chi tiết. */
export const L = ({ a, b, big, tone }: { a: ReactNode; b: ReactNode; big?: boolean; tone?: string }) => (
  <div className="flex justify-between gap-3 border-b border-slate-100 py-1.5 text-sm last:border-0">
    <span className="text-slate-600">{a}</span>
    <span className={[big ? 'font-bold' : '', 'text-right tabular-nums', tone ?? ''].join(' ')}>{b}</span>
  </div>
);

/** Ô số liệu nhanh. */
export const Stat = ({ label, value, tone, hint }: { label: string; value: ReactNode; tone?: string; hint?: ReactNode }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="text-xs text-slate-500">{label}</div>
    <div className={['mt-1 text-xl font-bold tabular-nums', tone ?? ''].join(' ')}>{value}</div>
    {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
  </div>
);

/** Bảng đơn giản: thead + tbody, tràn ngang trên màn hẹp. */
export function Table({ head, children, right = [] }: { head: ReactNode[]; children: ReactNode; right?: number[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-slate-500">
          <tr>
            {head.map((h, i) => (
              <th key={i} className={['px-3 py-2 font-medium whitespace-nowrap', right.includes(i) ? 'text-right' : ''].join(' ')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}
export const Td = ({ children, r, className }: { children?: ReactNode; r?: boolean; className?: string }) => (
  <td className={['px-3 py-2', r ? 'text-right tabular-nums' : '', className ?? ''].join(' ')}>{children}</td>
);
