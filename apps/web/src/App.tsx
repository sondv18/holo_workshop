// SPDX-License-Identifier: GPL-3.0-or-later
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import type { MeDto } from '@workshop/shared';
import { api, ApiError, setCsrf, setUnauthorizedHandler } from './lib/api.ts';
import { useApp } from './lib/store.ts';
import { t } from './lib/i18n.ts';
import { Layout } from './components/Layout.tsx';
import { Loading } from './components/ui.tsx';
import { Toasts } from './components/Toasts.tsx';
import { LoginPage } from './pages/Login.tsx';
import { useLive } from './lib/live.ts';
import { SetupPage } from './pages/Setup.tsx';
import { OnboardingProvider } from './onboarding/index.ts';

const Dashboard = lazy(() => import('./pages/Dashboard.tsx'));
const SalesOrders = lazy(() => import('./pages/SalesOrders.tsx'));
const SalesOrderDetail = lazy(() => import('./pages/SalesOrderDetail.tsx'));
const WorkOrders = lazy(() => import('./pages/WorkOrders.tsx'));
const WorkOrderDetail = lazy(() => import('./pages/WorkOrderDetail.tsx'));
const Plan = lazy(() => import('./pages/Plan.tsx'));
const Items = lazy(() => import('./pages/Items.tsx'));
const Boms = lazy(() => import('./pages/Boms.tsx'));
const Stages = lazy(() => import('./pages/Stages.tsx'));
const Trace = lazy(() => import('./pages/Trace.tsx'));
const Shift = lazy(() => import('./pages/Shift.tsx'));
const Reports = lazy(() => import('./pages/Reports.tsx'));
const Audit = lazy(() => import('./pages/Audit.tsx'));
const Users = lazy(() => import('./pages/Users.tsx'));
const Settings = lazy(() => import('./pages/Settings.tsx'));
const PrintDelivery = lazy(() => import('./pages/Print.tsx').then((m) => ({ default: m.PrintDelivery })));
const PrintWorkOrder = lazy(() => import('./pages/Print.tsx').then((m) => ({ default: m.PrintWorkOrder })));
const Guide = lazy(() => import('./onboarding/components.tsx'));

type Boot = 'loading' | 'setup' | 'login' | 'ready' | 'offline';

export function App() {
  const [boot, setBoot] = useState<Boot>('loading');
  const [needsToken, setNeedsToken] = useState(false);
  const setMe = useApp((s) => s.setMe);
  const setMode = useApp((s) => s.setMode);
  const setVersion = useApp((s) => s.setVersion);
  const me = useApp((s) => s.me);
  const can = useApp((s) => s.can);

  const load = async () => {
    try {
      const st = await api.get<{ setup: boolean; mode: 'desktop' | 'server'; needsToken: boolean; version: string }>('/setup/status');
      setMode(st.mode);
      setVersion(st.version);
      setNeedsToken(st.needsToken);
      if (!st.setup) return setBoot('setup');
      try {
        const m = await api.get<MeDto>('/auth/me');
        setCsrf(m.csrfToken);
        setMe(m);
        setBoot('ready');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) setBoot('login');
        else throw e;
      }
    } catch {
      setBoot('offline');
    }
  };

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setMe(null);
      setBoot('login');
    });
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (boot === 'loading') return <Loading />;
  if (boot === 'offline')
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div>
          <div className="text-lg font-semibold">{t('Không kết nối được máy chủ HOLO Workshop')}</div>
          <button className="mt-4 rounded bg-brand-600 px-4 py-2 text-white" onClick={() => void load()}>
            {t('Thử lại')}
          </button>
        </div>
      </div>
    );
  if (boot === 'setup')
    return (
      <>
        <SetupPage needsToken={needsToken} onDone={() => setBoot('login')} />
        <Toasts />
      </>
    );
  if (boot === 'login' || !me)
    return (
      <>
        <LoginPage onLogin={() => void load()} />
        <Toasts />
      </>
    );

  // Vào phần mềm: ai xem báo cáo tới Tổng quan; kinh doanh tới Đơn hàng; xưởng tới Lệnh sản xuất
  const home = can('report.view') ? '/dashboard' : can('order.create') ? '/sales-orders' : can('production.view') ? '/work-orders' : '/settings';
  // Trang in (phiếu giao hàng, lệnh sản xuất): không có khung menu
  if (/^\/print\//.test(location.pathname))
    return (
      <OnboardingProvider>
        <Suspense fallback={<Loading />}>
          <Live />
          <Routes>
            <Route path="/print/delivery/:id" element={<PrintDelivery />} />
            <Route path="/print/work-order/:id" element={<PrintWorkOrder />} />
          </Routes>
        </Suspense>
      </OnboardingProvider>
    );
  // Hướng dẫn / product tour (module độc lập, xem docs/onboarding.md)
  return (
    <OnboardingProvider>
      <Live />
      <Layout>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Navigate to={home} replace />} />
            <Route path="/sales-orders" element={<SalesOrders />} />
            <Route path="/sales-orders/:id" element={<SalesOrderDetail />} />
            <Route path="/work-orders" element={<WorkOrders />} />
            <Route path="/work-orders/:id" element={<WorkOrderDetail />} />
            <Route path="/plan" element={<Plan />} />
            <Route path="/items" element={<Items />} />
            <Route path="/boms" element={<Boms />} />
            <Route path="/stages" element={<Stages />} />
            <Route path="/trace" element={<Trace />} />
            <Route path="/shift" element={<Shift />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="/users" element={<Users />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/guide" element={<Guide />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Layout>
      <Toasts />
    </OnboardingProvider>
  );
}

/** Nhận thông báo dữ liệu đổi từ máy chủ để các màn hình đang mở tự cập nhật. */
function Live() {
  useLive();
  return null;
}
