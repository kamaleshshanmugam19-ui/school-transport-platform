import { Navigate, useLocation } from 'react-router-dom';
import { useTransportStore } from '../store/useTransportStore';
import type { UserRole } from '../types/transport';

interface ProtectedRouteProps {
  allowedRoles: UserRole[];
  children: React.ReactNode;
}

const ROLE_HOME: Record<UserRole, string> = {
  admin: '/admin',
  driver: '/driver',
  parent: '/parent',
};

export function ProtectedRoute({
  allowedRoles,
  children,
}: ProtectedRouteProps) {
  const location = useLocation();
  const session = useTransportStore((s) => s.session);

  if (!session?.isAuthenticated) {
    const preferredRole: UserRole = allowedRoles[0] ?? 'parent';
    const fullTarget = `${location.pathname}${location.search}`;
    const hasCustomQuery = Boolean(location.search);
    const loginPath = hasCustomQuery
      ? `/login?role=${preferredRole}&redirect=${encodeURIComponent(fullTarget)}`
      : `/login?role=${preferredRole}`;
    return <Navigate to={loginPath} replace />;
  }

  if (!allowedRoles.includes(session.role)) {
    return <Navigate to={ROLE_HOME[session.role]} replace />;
  }

  return <>{children}</>;
}
