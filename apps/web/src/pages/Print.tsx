// SPDX-License-Identifier: GPL-3.0-or-later
// Trang in A4 / A5 không có khung menu: phiếu giao hàng (kèm số lô) và phiếu lệnh sản xuất.
import { useEffect, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { DeliveryDto, ShopDto, WoDetailDto } from '@workshop/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { autoPrint } from '../lib/print.ts';
import { fmtDate, fmtDateTime, fmtMilli, fmtNum, fmtVnd } from '../lib/format.ts';
import { Loading } from '../components/ui.tsx';

function Sheet({ shop, title, code, children }: { shop?: ShopDto; title: string; code: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl bg-white p-6 text-sm text-black">
      <div className="flex justify-between border-b border-black pb-2">
        <div>
          <div className="text-base font-bold">{shop?.name}</div>
          {shop?.address && <div>{shop.address}</div>}
          {shop?.phone && <div>{shop.phone}</div>}
        </div>
        <div className="text-right">
          <div className="text-lg font-bold uppercase">{title}</div>
          <div>{code}</div>
        </div>
      </div>
      {children}
    </div>
  );
}

const th = 'border border-black px-2 py-1 text-left font-semibold';
const td = 'border border-black px-2 py-1';

export function PrintDelivery() {
  const { id = '' } = useParams();
  const shop = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const q = useQuery({ queryKey: ['delivery', id], queryFn: () => api.get<DeliveryDto>(`/deliveries/${id}`) });
  useEffect(() => {
    if (q.data && shop.data) autoPrint();
  }, [q.data, shop.data]);
  const d = q.data;
  if (!d) return <Loading />;
  return (
    <Sheet shop={shop.data} title={t('Phiếu giao hàng')} code={d.code}>
      <div className="my-3 grid grid-cols-2 gap-1">
        <div>
          {t('Khách hàng')}: <b>{d.customerName}</b> {d.customerPhone}
        </div>
        <div className="text-right">
          {t('Đơn hàng')}: {d.soCode} · {fmtDateTime(d.createdAt)}
        </div>
        {d.address && (
          <div className="col-span-2">
            {t('Địa chỉ giao')}: {d.address}
          </div>
        )}
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>{t('Sản phẩm')}</th>
            <th className={th}>{t('Số lô')}</th>
            <th className={th + ' text-right'}>{t('Số lượng')}</th>
            <th className={th + ' text-right'}>{t('Đơn giá')}</th>
            <th className={th + ' text-right'}>{t('Thành tiền')}</th>
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l, i) => (
            <tr key={i}>
              <td className={td}>{l.name}</td>
              <td className={td}>{l.lots.map((x) => `${x.code} (${fmtMilli(x.qtyMilli)})`).join(', ')}</td>
              <td className={td + ' text-right'}>
                {fmtNum(l.qty)} {l.unit}
              </td>
              <td className={td + ' text-right'}>{fmtVnd(l.unitPrice)}</td>
              <td className={td + ' text-right'}>{fmtVnd(l.unitPrice * l.qty)}</td>
            </tr>
          ))}
          <tr>
            <td className={td + ' font-semibold'} colSpan={4}>
              {t('Tổng giá trị hàng giao')}
            </td>
            <td className={td + ' text-right font-semibold'}>{fmtVnd(d.amount)}</td>
          </tr>
        </tbody>
      </table>
      {d.note && <p className="mt-2">{d.note}</p>}
      <div className="mt-8 grid grid-cols-2 text-center">
        <div>
          <b>{t('Người giao')}</b>
          <div className="mt-12">{d.user}</div>
        </div>
        <div>
          <b>{t('Người nhận')}</b>
          <div className="mt-12">{d.receiver}</div>
        </div>
      </div>
      {shop.data?.receiptFooter && <p className="mt-6 text-center text-xs">{shop.data.receiptFooter}</p>}
    </Sheet>
  );
}

export function PrintWorkOrder() {
  const { id = '' } = useParams();
  const shop = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const q = useQuery({ queryKey: ['work-order', id], queryFn: () => api.get<WoDetailDto>(`/work-orders/${id}`) });
  useEffect(() => {
    if (q.data && shop.data) autoPrint();
  }, [q.data, shop.data]);
  const w = q.data?.wo;
  if (!w) return <Loading />;
  return (
    <Sheet shop={shop.data} title={t('Lệnh sản xuất')} code={w.code}>
      <div className="my-3 grid grid-cols-2 gap-1">
        <div>
          {t('Sản phẩm')}: <b>{w.itemName}</b> · BOM v{w.bomVersion}
        </div>
        <div className="text-right">
          {t('Số lượng')}: <b>{fmtNum(w.qty)}</b> {w.unit}
        </div>
        <div>
          {t('Ngày kế hoạch')}: {fmtDate(w.planDay)}
        </div>
        <div className="text-right">{w.dueAt ? `${t('Hạn')}: ${fmtDateTime(w.dueAt)}` : ''}</div>
        {w.soCode && (
          <div className="col-span-2">
            {t('Đơn hàng')}: {w.soCode} · {w.customerName}
          </div>
        )}
      </div>
      <h3 className="mt-3 font-semibold">{t('Vật tư')}</h3>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>{t('Vật tư')}</th>
            <th className={th + ' text-right'}>{t('Cần')}</th>
            <th className={th + ' text-right'}>{t('Đã cấp')}</th>
            <th className={th}>{t('Lô')}</th>
          </tr>
        </thead>
        <tbody>
          {w.materials.map((m) => (
            <tr key={m.itemId}>
              <td className={td}>
                {m.code} · {m.name}
              </td>
              <td className={td + ' text-right'}>
                {fmtMilli(m.requiredMilli)} {m.unit}
              </td>
              <td className={td + ' text-right'}>{fmtMilli(m.issuedMilli)}</td>
              <td className={td}>{m.lots.map((l) => l.lotCode).join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3 className="mt-3 font-semibold">{t('Công đoạn')}</h3>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>{t('Công đoạn')}</th>
            <th className={th + ' text-right'}>{t('Giây / sản phẩm')}</th>
            <th className={th}>{t('Đạt')}</th>
            <th className={th}>{t('Lỗi')}</th>
            <th className={th}>{t('Người làm · ký')}</th>
          </tr>
        </thead>
        <tbody>
          {w.ops.map((o) => (
            <tr key={o.id}>
              <td className={td}>
                {o.seq}. {o.stageName}
              </td>
              <td className={td + ' text-right'}>{fmtNum(o.stdSec)}</td>
              <td className={td}>{o.goodQty || ''}</td>
              <td className={td}>{o.scrapQty || ''}</td>
              <td className={td}></td>
            </tr>
          ))}
        </tbody>
      </table>
      {w.note && <p className="mt-2">{w.note}</p>}
    </Sheet>
  );
}
