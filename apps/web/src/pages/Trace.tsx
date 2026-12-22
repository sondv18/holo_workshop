// SPDX-License-Identifier: GPL-3.0-or-later
// Truy xuất lô: nhập mã lô, mã lệnh, mã phiếu giao hoặc số lô nhà cung cấp →
// truy ngược tới lô vật tư và nhà cung cấp, truy xuôi tới lệnh đã dùng và khách hàng đã nhận.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpLeft, Search, Truck } from 'lucide-react';
import { LOT_SOURCE_LABELS, type TraceDto, type TraceNodeDto } from '@workshop/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtMilli } from '../lib/format.ts';
import { Button, Card, Empty, Input, Loading, PageHeader } from '../components/ui.tsx';
import { KindBadge } from '../components/ws.tsx';

export default function Trace() {
  const [sp, setSp] = useSearchParams();
  const code = sp.get('code') ?? '';
  const [text, setText] = useState(code);
  const q = useQuery({ queryKey: ['trace', code], queryFn: () => api.get<TraceDto>(`/trace?code=${encodeURIComponent(code)}`), enabled: !!code });
  return (
    <div className="space-y-4">
      <PageHeader title={t('Truy xuất lô')} subtitle={t('Lô này làm từ lô vật tư nào, của nhà cung cấp nào, đã giao cho khách nào')} />
      <form
        className="flex max-w-xl gap-2"
        data-tour="trace-search"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) setSp({ code: text.trim() });
        }}
      >
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" autoFocus placeholder={t('Mã lô, mã lệnh, mã phiếu giao, số lô nhà cung cấp')} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <Button type="submit">{t('Truy xuất')}</Button>
      </form>
      {!code ? null : q.isLoading ? (
        <Loading />
      ) : !q.data?.roots.length ? (
        <Empty title={t('Không tìm thấy lô nào khớp')} />
      ) : (
        q.data.roots.map((r) => (
          <Card key={r.lotId} tour="trace-result">
            <Node n={r} depth={0} />
          </Card>
        ))
      )}
    </div>
  );
}

function Node({ n, depth }: { n: TraceNodeDto; depth: number }) {
  return (
    <div className={depth ? 'ml-4 border-l-2 border-slate-200 pl-3' : ''}>
      <div className="flex flex-wrap items-center gap-2 py-1 text-sm">
        <Link to={`/trace?code=${encodeURIComponent(n.lotCode)}`} className="font-semibold text-brand-700 hover:underline">
          {n.lotCode}
        </Link>
        <span>{n.itemName}</span>
        <KindBadge k={n.itemKind} />
        <span className="tabular-nums text-slate-600">
          {fmtMilli(n.qtyMilli)} {n.unit}
          {depth === 0 && ` · ${t('còn {q}', { q: fmtMilli(n.qtyLeftMilli) })}`}
        </span>
        <span className="text-xs text-slate-500">
          {t(LOT_SOURCE_LABELS[n.source])}
          {n.supplier ? ` · ${n.supplier}` : ''}
          {n.supplierLot ? ` · ${t('lô NCC')} ${n.supplierLot}` : ''} · {fmtDateTime(n.receivedAt)}
        </span>
      </div>
      {n.madeFrom && (
        <div className="ml-2">
          <div className="flex items-center gap-1 text-xs font-medium text-slate-500">
            <ArrowUpLeft size={14} /> {t('Làm từ lệnh')}{' '}
            <Link to={`/work-orders/${n.madeFrom.woId}`} className="text-brand-700 hover:underline">
              {n.madeFrom.woCode}
            </Link>
          </div>
          {n.madeFrom.inputs.map((x) => (
            <Node key={`in-${x.lotId}`} n={x} depth={depth + 1} />
          ))}
        </div>
      )}
      {n.usedIn.map((u) => (
        <div key={u.woId} className="ml-2">
          <div className="flex items-center gap-1 text-xs font-medium text-slate-500">
            <ArrowDownRight size={14} /> {t('Đã cấp {q} cho lệnh', { q: fmtMilli(u.qtyMilli) })}{' '}
            <Link to={`/work-orders/${u.woId}`} className="text-brand-700 hover:underline">
              {u.woCode}
            </Link>{' '}
            · {u.itemName}
          </div>
          {u.outputs.map((x) => (
            <Node key={`out-${x.lotId}`} n={x} depth={depth + 1} />
          ))}
        </div>
      ))}
      {n.deliveries.map((d) => (
        <div key={d.deliveryId} className="ml-2 flex items-center gap-1 text-xs text-emerald-700">
          <Truck size={14} /> {d.deliveryCode} · {d.soCode} · {d.customerName} · {fmtMilli(d.qtyMilli)} {n.unit} · {fmtDateTime(d.at)}
        </div>
      ))}
    </div>
  );
}
