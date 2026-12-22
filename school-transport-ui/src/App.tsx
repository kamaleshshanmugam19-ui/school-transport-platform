import { App as AntdApp, ConfigProvider, Spin, theme } from 'antd';
import { Suspense, lazy, memo, useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ProtectedRoute } from './components/ProtectedRoute';
import { RoleSwitcher } from './components/RoleSwitcher';
import { DELAY_THRESHOLD_MIN } from './data/mockData';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { useTransportStore } from './store/useTransportStore';

const ForgotPasswordPage = lazy(() =>
  import('./pages/ForgotPasswordPage').then((m) => ({
    default: m.ForgotPasswordPage,
  })),
);
const ParentDashboard = lazy(() =>
  import('./pages/ParentDashboard').then((m) => ({
    default: m.ParentDashboard,
  })),
);
const ParentTracker = lazy(() =>
  import('./pages/ParentTracker').then((m) => ({
    default: m.ParentTracker,
  })),
);
const ParentPayments = lazy(() =>
  import('./pages/ParentPayments').then((m) => ({
    default: m.ParentPayments,
  })),
);
const DriverSimulator = lazy(() =>
  import('./pages/DriverSimulator').then((m) => ({
    default: m.DriverSimulator,
  })),
);
const AdminDashboard = lazy(() =>
  import('./pages/AdminDashboard').then((m) => ({
    default: m.AdminDashboard,
  })),
);
const AdminControlTower = lazy(() =>
  import('./pages/AdminControlTower').then((m) => ({
    default: m.AdminControlTower,
  })),
);
const AdminManagement = lazy(() =>
  import('./pages/AdminManagement').then((m) => ({
    default: m.AdminManagement,
  })),
);
const AdminPayments = lazy(() =>
  import('./pages/AdminPayments').then((m) => ({
    default: m.AdminPayments,
  })),
);
const AdminAiOptimisation = lazy(() =>
  import('./pages/AdminAiOptimisation').then((m) => ({
    default: m.AdminAiOptimisation,
  })),
);
const AdminSafetyAnalytics = lazy(() =>
  import('./pages/AdminSafetyAnalytics').then((m) => ({
    default: m.AdminSafetyAnalytics,
  })),
);
const AdminTripHistory = lazy(() =>
  import('./pages/AdminTripHistory').then((m) => ({
    default: m.AdminTripHistory,
  })),
);

function RouteLoadingFallback() {
  return (
    <div
      style={{
        minHeight: '65vh',
        display: 'grid',
        placeItems: 'center',
      }}
      role="status"
      aria-label="Loading portal"
    >
      <Spin size="large" />
    </div>
  );
}

function RootEntry() {
  const session = useTransportStore((s) => s.session);
  if (session?.isAuthenticated) {
    return <Navigate to={`/${session.role}`} replace />;
  }
  return <LandingPage />;
}

function RootRedirect() {
  const session = useTransportStore((s) => s.session);
  if (session?.isAuthenticated) {
    return <Navigate to={`/${session.role}`} replace />;
  }
  return <Navigate to="/login" replace />;
}

const TransportSimulationLoop = memo(function TransportSimulationLoop() {
  const { notification } = AntdApp.useApp();
  const buses = useTransportStore((s) => s.buses);
  const notifiedDelaysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timer = window.setInterval(() => {
      const state = useTransportStore.getState();
      state.tickClock();
      const now = Date.now();
      Object.values(state.trips).forEach((trip) => {
        if (trip.status === 'in_progress' && trip.isSimulating) {
          const last = trip.lastPingAt ?? trip.startedAt ?? 0;
          if (now - last >= trip.gpsIntervalSec * 1000) {
            state.sendGpsPing(trip.busId, 'simulator');
          }
        }
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  // Real-time deduplicated delay (>5 min) notification toast
  useEffect(() => {
    buses.forEach((bus) => {
      const key = `${bus.id}:${bus.delayMinutes}`;
      if (bus.delayMinutes > DELAY_THRESHOLD_MIN) {
        const prefix = `${bus.id}:`;
        const alreadyNotified = Array.from(notifiedDelaysRef.current).some(
          (k) => k.startsWith(prefix),
        );
        if (!alreadyNotified) {
          notifiedDelaysRef.current.add(key);
          notification.warning({
            title: `${bus.code} Delayed >5 min (+${bus.delayMinutes} mins)`,
            description: `Route ${bus.routeName} predicted arrival delayed. Updated ETAs pushed.`,
            placement: 'topRight',
            duration: 5,
          });
        }
      } else {
        Array.from(notifiedDelaysRef.current).forEach((k) => {
          if (k.startsWith(`${bus.id}:`)) {
            notifiedDelaysRef.current.delete(k);
          }
        });
      }
    });
  }, [buses, notification]);

  return null;
});

export default function App() {
  const themeMode = useTransportStore((s) => s.themeMode);
  const isDark = themeMode === 'dark';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeMode);
  }, [themeMode]);

  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          colorPrimary: '#2563EB',
          colorInfo: '#06B6D4',
          colorSuccess: '#10B981',
          colorWarning: '#F59E0B',
          colorError: '#EF4444',
          colorLink: '#2563EB',
          colorBgBase: isDark ? '#0B1120' : '#F8FAFC',
          colorBgContainer: isDark ? '#111827' : '#FFFFFF',
          colorBgElevated: isDark ? '#1E293B' : '#FFFFFF',
          colorBgLayout: isDark ? '#0B1120' : '#F8FAFC',
          colorBorder: isDark ? '#334155' : '#E2E8F0',
          colorBorderSecondary: isDark ? '#334155' : '#E2E8F0',
          colorText: isDark ? '#F8FAFC' : '#0F172A',
          colorTextSecondary: isDark ? '#94A3B8' : '#64748B',
          borderRadius: 10,
          fontFamily:
            "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        },
        components: {
          Layout: {
            bodyBg: isDark ? '#0B1120' : '#F8FAFC',
            headerBg: isDark ? '#111827' : '#FFFFFF',
            siderBg: isDark ? '#111827' : '#FFFFFF',
          },
          Card: {
            colorBgContainer: isDark ? '#111827' : '#FFFFFF',
            colorBorderSecondary: isDark ? '#334155' : '#E2E8F0',
          },
          Modal: {
            contentBg: isDark ? '#1E293B' : '#FFFFFF',
            headerBg: isDark ? '#1E293B' : '#FFFFFF',
          },
          Drawer: {
            colorBgElevated: isDark ? '#111827' : '#FFFFFF',
          },
          Table: {
            colorBgContainer: isDark ? '#111827' : '#FFFFFF',
            headerBg: isDark ? '#1E293B' : '#F8FAFC',
            rowHoverBg: isDark ? '#1E293B' : '#F1F5F9',
          },
        },
      }}
    >
      <AntdApp>
        <ErrorBoundary title="Transport Control Tower encountered a rendering issue">
          <BrowserRouter basename={import.meta.env.BASE_URL}>
            <TransportSimulationLoop />
            <ErrorBoundary title="Portal route encountered a rendering error">
              <Suspense fallback={<RouteLoadingFallback />}>
              <Routes>
                <Route path="/" element={<RootEntry />} />
                <Route path="/landing" element={<LandingPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route
                  path="/forgot-password"
                  element={<ForgotPasswordPage />}
                />

                {/* Parent RBAC Routes */}
                <Route
                  path="/parent"
                  element={
                    <ProtectedRoute allowedRoles={['parent']}>
                      <ParentDashboard />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/parent/tracker"
                  element={
                    <ProtectedRoute allowedRoles={['parent']}>
                      <ParentTracker />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/parent/payments"
                  element={
                    <ProtectedRoute allowedRoles={['parent']}>
                      <ParentPayments />
                    </ProtectedRoute>
                  }
                />

                {/* Driver RBAC Routes */}
                <Route
                  path="/driver"
                  element={
                    <ProtectedRoute allowedRoles={['driver']}>
                      <DriverSimulator />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/driver/trip"
                  element={
                    <ProtectedRoute allowedRoles={['driver']}>
                      <DriverSimulator />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/driver/stops"
                  element={
                    <ProtectedRoute allowedRoles={['driver']}>
                      <DriverSimulator />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/driver/simulator"
                  element={
                    <ProtectedRoute allowedRoles={['driver']}>
                      <DriverSimulator />
                    </ProtectedRoute>
                  }
                />

                {/* Admin RBAC Routes */}
                <Route
                  path="/admin"
                  element={
                    <ProtectedRoute allowedRoles={['admin']}>
                      <AdminDashboard />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/control-tower"
                  element={
                    <ProtectedRoute allowedRoles={['admin']}>
                      <AdminControlTower />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/fleet"
                  element={
                    <ProtectedRoute allowedRoles={['admin']}>
                      <AdminManagement />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/payments"
                  element={
                    <ProtectedRoute allowedRoles={['admin']}>
                      <AdminPayments />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/ai-optimisation"
                  element={
                    <ProtectedRoute allowedRoles={['admin']}>
                      <AdminAiOptimisation />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/safety"
                  element={
                    <ProtectedRoute allowedRoles={['admin']}>
                      <AdminSafetyAnalytics />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/trip-history"
                  element={
                    <ProtectedRoute allowedRoles={['admin']}>
                      <AdminTripHistory />
                    </ProtectedRoute>
                  }
                />

                <Route path="*" element={<RootRedirect />} />
              </Routes>
            </Suspense>
            </ErrorBoundary>
            {import.meta.env.DEV && <RoleSwitcher />}
          </BrowserRouter>
        </ErrorBoundary>
      </AntdApp>
    </ConfigProvider>
  );
}
