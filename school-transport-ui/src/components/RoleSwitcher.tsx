import {
  CarOutlined,
  ControlOutlined,
  LockOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { Button, Segmented, Tooltip } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import { useT, useTransportStore } from '../store/useTransportStore';
import type { UserRole } from '../types/transport';

const ROLE_ROUTES: Record<UserRole, string> = {
  parent: '/parent',
  driver: '/driver',
  admin: '/admin',
};

export function RoleSwitcher() {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const session = useTransportStore((s) => s.session);
  const devSwitchRole = useTransportStore((s) => s.devSwitchRole);
  const logout = useTransportStore((s) => s.logout);

  const currentRole: UserRole | undefined = session?.isAuthenticated
    ? session.role
    : undefined;

  const handleChange = (value: UserRole) => {
    devSwitchRole(value);
    navigate(ROLE_ROUTES[value]);
  };

  if (import.meta.env.PROD) {
    return null;
  }

  return (
    <div
      className="role-switcher-pill"
      role="navigation"
      aria-label="Dev persona switcher"
    >
      <Tooltip title="Dev Quick Switcher — jump directly into any portal session for live demos">
        <span className="role-switcher-badge">
          <span className="role-switcher-dot" />
          DEV
        </span>
      </Tooltip>
      <Segmented<UserRole>
        size="small"
        value={currentRole}
        onChange={handleChange}
        options={[
          {
            value: 'parent',
            label: (
              <span className="role-pill-label">
                <TeamOutlined />
                <span>{t('role.parent')}</span>
              </span>
            ),
          },
          {
            value: 'driver',
            label: (
              <span className="role-pill-label">
                <CarOutlined />
                <span>{t('role.driver')}</span>
              </span>
            ),
          },
          {
            value: 'admin',
            label: (
              <span className="role-pill-label">
                <ControlOutlined />
                <span>{t('role.admin')}</span>
              </span>
            ),
          },
        ]}
      />
      {location.pathname !== '/login' && (
        <Tooltip title="Lock / Return to Login Screen">
          <Button
            size="small"
            type="text"
            icon={<LockOutlined style={{ color: '#cbd5e1' }} />}
            onClick={() => {
              logout();
              navigate('/login');
            }}
          />
        </Tooltip>
      )}
    </div>
  );
}
