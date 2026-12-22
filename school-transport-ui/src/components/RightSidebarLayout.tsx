import {
  LogoutOutlined,
  MenuFoldOutlined,
  MenuOutlined,
  MenuUnfoldOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  Avatar,
  Badge,
  Button,
  Drawer,
  Grid,
  Layout,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { memo, useEffect, useRef, useState } from 'react';
import { useT, useTransportStore } from '../store/useTransportStore';
import { PreferenceControls } from './PreferenceControls';

const { Header, Sider, Content } = Layout;
const { Text } = Typography;

export interface SidebarNavItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  badgeCount?: number;
  badgeColor?: string;
  onClick: () => void;
}

export interface SidebarNavGroup {
  key: string;
  heading: string;
  items: SidebarNavItem[];
}

interface RightSidebarLayoutProps {
  roleLabel: string;
  roleColor?: string;
  headerLeftExtra?: React.ReactNode;
  headerCenter?: React.ReactNode;
  headerRightExtra?: React.ReactNode;
  userName: string;
  userSubtitle: string;
  onLogout: () => void;
  navGroups: SidebarNavGroup[];
  fullBleed?: boolean;
  bodyClassName?: string;
  children: React.ReactNode;
}

interface SidebarMenuContentProps {
  collapsed: boolean;
  navGroups: SidebarNavGroup[];
  userName: string;
  userSubtitle: string;
  roleColor: string;
  logoutLabel: string;
  onLogout: () => void;
  onItemExecuted?: () => void;
}

const SidebarMenuContent = memo(function SidebarMenuContent({
  collapsed,
  navGroups,
  userName,
  userSubtitle,
  roleColor,
  logoutLabel,
  onLogout,
  onItemExecuted,
}: SidebarMenuContentProps) {
  return (
    <div className={`right-sider-inner${collapsed ? ' is-collapsed' : ''}`}>
      <div className="right-sider-scroll">
        {navGroups.map((group) => (
          <div key={group.key} className="right-sider-group">
            {!collapsed ? (
              <div className="right-sider-heading">{group.heading}</div>
            ) : (
              <div className="right-sider-divider" aria-hidden="true" />
            )}

            <div className="right-sider-list" role="menu">
              {group.items.map((item) => {
                const btn = (
                  <button
                    key={item.key}
                    type="button"
                    role="menuitem"
                    aria-current={item.active ? 'page' : undefined}
                    className={`right-sider-item${item.active ? ' is-active' : ''}${
                      collapsed ? ' is-collapsed' : ''
                    }`}
                    onClick={() => {
                      item.onClick();
                      onItemExecuted?.();
                    }}
                  >
                    <span className="right-sider-item-left">
                      <span className="right-sider-item-icon">{item.icon}</span>
                      {!collapsed && (
                        <span className="right-sider-item-label">
                          {item.label}
                        </span>
                      )}
                    </span>
                    {typeof item.badgeCount === 'number' &&
                      item.badgeCount > 0 &&
                      !collapsed && (
                        <Badge
                          count={item.badgeCount}
                          color={item.badgeColor}
                          size="small"
                          style={{ boxShadow: 'none' }}
                        />
                      )}
                    {typeof item.badgeCount === 'number' &&
                      item.badgeCount > 0 &&
                      collapsed && (
                        <span
                          className="right-sider-collapsed-dot"
                          style={{
                            background: item.badgeColor ?? '#1677ff',
                          }}
                        />
                      )}
                  </button>
                );

                return collapsed ? (
                  <Tooltip key={item.key} title={item.label} placement="left">
                    {btn}
                  </Tooltip>
                ) : (
                  btn
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className={`right-sider-footer${collapsed ? ' is-collapsed' : ''}`}>
        {!collapsed ? (
          <div className="right-sider-user-card">
            <Avatar
              size={34}
              icon={<UserOutlined />}
              style={{
                backgroundColor:
                  roleColor === 'green' ||
                  roleColor === 'emerald' ||
                  roleColor === '#10B981'
                    ? '#10B981'
                    : roleColor === 'cyan' || roleColor === '#06B6D4'
                      ? '#06B6D4'
                      : roleColor === 'purple'
                        ? '#7c3aed'
                        : '#2563EB',
                flexShrink: 0,
              }}
            />
            <div className="right-sider-user-meta">
              <Text strong ellipsis style={{ fontSize: 12, display: 'block' }}>
                {userName}
              </Text>
              <Text
                type="secondary"
                ellipsis
                style={{ fontSize: 10, display: 'block' }}
              >
                {userSubtitle}
              </Text>
            </div>
          </div>
        ) : (
          <Tooltip title={`${userName} · ${userSubtitle}`} placement="left">
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <Avatar
                size={32}
                icon={<UserOutlined />}
                style={{
                  backgroundColor:
                    roleColor === 'green' ||
                    roleColor === 'emerald' ||
                    roleColor === '#10B981'
                      ? '#10B981'
                      : roleColor === 'cyan' || roleColor === '#06B6D4'
                        ? '#06B6D4'
                        : roleColor === 'purple'
                          ? '#7c3aed'
                          : '#2563EB',
                }}
              />
            </div>
          </Tooltip>
        )}

        {collapsed ? (
          <Tooltip title={logoutLabel} placement="left">
            <Button
              block
              danger
              size="middle"
              icon={<LogoutOutlined />}
              onClick={onLogout}
              aria-label={logoutLabel}
            />
          </Tooltip>
        ) : (
          <Button
            block
            danger
            icon={<LogoutOutlined />}
            onClick={onLogout}
            style={{ marginTop: 8, fontWeight: 600 }}
          >
            {logoutLabel}
          </Button>
        )}
      </div>
    </div>
  );
});

export const RightSidebarLayout = memo(function RightSidebarLayout({
  roleLabel,
  roleColor = 'blue',
  headerLeftExtra,
  headerCenter,
  headerRightExtra,
  userName,
  userSubtitle,
  onLogout,
  navGroups,
  fullBleed = false,
  bodyClassName,
  children,
}: RightSidebarLayoutProps) {
  const t = useT();
  const themeMode = useTransportStore((s) => s.themeMode);
  const screens = Grid.useBreakpoint();
  const isDesktop =
    screens.lg !== undefined
      ? screens.lg
      : typeof window !== 'undefined'
        ? window.innerWidth >= 992
        : true;

  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const resizeTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (resizeTimerRef.current !== null) {
        window.clearTimeout(resizeTimerRef.current);
      }
    },
    [],
  );

  // Notify MapLibre instances during and after sidebar expand/collapse CSS transition
  const triggerMapResize = () => {
    window.dispatchEvent(new Event('resize'));
    if (resizeTimerRef.current !== null) {
      window.clearTimeout(resizeTimerRef.current);
    }
    resizeTimerRef.current = window.setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
      resizeTimerRef.current = null;
    }, 240);
  };

  const handleToggleSidebar = () => {
    if (isDesktop) {
      setCollapsed((c) => !c);
      triggerMapResize();
    } else {
      setMobileDrawerOpen((o) => !o);
    }
  };

  const roleAccentHex =
    roleColor === 'green' ||
    roleColor === 'emerald' ||
    roleColor === '#10B981'
      ? '#10B981'
      : roleColor === 'cyan' || roleColor === '#06B6D4'
        ? '#06B6D4'
        : roleColor === 'purple'
          ? '#7c3aed'
          : '#2563EB';

  return (
    <Layout
      className={fullBleed ? 'portal-shell-full' : 'portal-shell-page'}
      data-portal-theme={themeMode}
      style={{ '--portal-role-accent': roleAccentHex } as React.CSSProperties}
    >
      {/* Slim Single-Row Header */}
      <Header className="portal-top-header">
        <div className="portal-header-left">
          <Tag
            color={roleColor}
            variant="solid"
            style={{ marginInlineEnd: 0, fontWeight: 700, flexShrink: 0 }}
          >
            {roleLabel}
          </Tag>
          {headerLeftExtra}
        </div>

        <div className="portal-header-center">{headerCenter}</div>

        <div className="portal-header-right">
          <PreferenceControls compact />
          {headerRightExtra}
          <Tooltip title={`${userName} · ${userSubtitle}`}>
            <span className="portal-user-pill">
              <UserOutlined />
              <span className="portal-user-pill-name">{userName}</span>
            </span>
          </Tooltip>
          <Tooltip
            title={
              isDesktop
                ? collapsed
                  ? 'Expand Right Menu'
                  : 'Collapse Right Menu'
                : 'Open Menu'
            }
          >
            <Button
              size="small"
              type="text"
              className="portal-menu-toggle-btn"
              icon={
                isDesktop ? (
                  collapsed ? (
                    <MenuFoldOutlined />
                  ) : (
                    <MenuUnfoldOutlined />
                  )
                ) : (
                  <MenuOutlined />
                )
              }
              onClick={handleToggleSidebar}
              aria-label="Toggle right navigation sidebar"
            />
          </Tooltip>
        </div>
      </Header>

      <Layout hasSider className="portal-body-layout">
        <Content
          className={
            fullBleed
              ? `admin-full-body${bodyClassName ? ` ${bodyClassName}` : ''}`
              : `portal-page-content${bodyClassName ? ` ${bodyClassName}` : ''}`
          }
        >
          {children}
        </Content>

        {isDesktop && (
          <Sider
            width={260}
            collapsedWidth={72}
            collapsible
            collapsed={collapsed}
            trigger={null}
            theme={themeMode}
            className="portal-right-sider"
          >
            <SidebarMenuContent
              collapsed={collapsed}
              navGroups={navGroups}
              userName={userName}
              userSubtitle={userSubtitle}
              roleColor={roleColor}
              logoutLabel={t('common.logout')}
              onLogout={onLogout}
            />
          </Sider>
        )}
      </Layout>

      {/* Mobile Right Slide-out Drawer */}
      <Drawer
        placement="right"
        size={276}
        open={!isDesktop && mobileDrawerOpen}
        onClose={() => setMobileDrawerOpen(false)}
        styles={{ body: { padding: 0 } }}
        title={
          <Space size={8}>
            <Tag color={roleColor} variant="solid" style={{ marginInlineEnd: 0 }}>
              {roleLabel}
            </Tag>
            <Text strong style={{ fontSize: 13 }}>
              {userName}
            </Text>
          </Space>
        }
      >
        <SidebarMenuContent
          collapsed={false}
          navGroups={navGroups}
          userName={userName}
          userSubtitle={userSubtitle}
          roleColor={roleColor}
          logoutLabel={t('common.logout')}
          onLogout={() => {
            setMobileDrawerOpen(false);
            onLogout();
          }}
          onItemExecuted={() => setMobileDrawerOpen(false)}
        />
      </Drawer>
    </Layout>
  );
});
