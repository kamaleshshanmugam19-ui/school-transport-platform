import {
  CarOutlined,
  ControlOutlined,
  LockOutlined,
  LoginOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Divider,
  Flex,
  Form,
  Input,
  Space,
  Tag,
  Typography,
} from 'antd';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { PreferenceControls } from '../components/PreferenceControls';
import { DEMO_ACCOUNTS, SCHOOL_CAMPUS } from '../data/mockData';
import { isFirebaseConfigured } from '../lib/firebase';
import { signInUser } from '../services/transportService';
import { useT, useTransportStore } from '../store/useTransportStore';
import type { DemoAccount, UserRole } from '../types/transport';

const { Title, Text } = Typography;

function parseRoleQuery(value: string | null): UserRole {
  if (value === 'admin' || value === 'driver' || value === 'parent') {
    return value;
  }
  return 'parent';
}

export function LoginPage() {
  const t = useT();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const session = useTransportStore((s) => s.session);
  const loginWithCredentials = useTransportStore((s) => s.loginWithCredentials);
  const loginWithFirebaseProfile = useTransportStore(
    (s) => s.loginWithFirebaseProfile,
  );

  const [selectedRole, setSelectedRole] = useState<UserRole>(() =>
    parseRoleQuery(searchParams.get('role')),
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [form] = Form.useForm();

  useEffect(() => {
    const requested = searchParams.get('role');
    if (requested === 'admin' || requested === 'driver' || requested === 'parent') {
      const match = DEMO_ACCOUNTS.find((a) => a.role === requested);
      if (match) {
        form.setFieldsValue({
          emailOrPhone: match.emailOrPhone,
          password: match.password,
        });
      }
    }
  }, [searchParams, form]);

  const rawRedirect = searchParams.get('redirect') || '';
  const resolvePostLoginRoute = (role: UserRole) =>
    rawRedirect.startsWith(`/${role}`) ? rawRedirect : `/${role}`;

  if (session?.isAuthenticated) {
    return <Navigate to={resolvePostLoginRoute(session.role)} replace />;
  }

  const roleDemos = DEMO_ACCOUNTS.filter((a) => a.role === selectedRole);
  const roleBadgeLabel =
    selectedRole === 'admin'
      ? 'ADMIN'
      : selectedRole === 'driver'
        ? 'DRIVER'
        : 'PARENT';

  const roleCards: Array<{
    role: UserRole;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    accent: string;
  }> = [
    {
      role: 'admin',
      title: t('role.admin'),
      subtitle: t('nav.controlTower'),
      icon: <ControlOutlined />,
      accent: '#2563EB',
    },
    {
      role: 'driver',
      title: t('role.driver'),
      subtitle: t('driver.title'),
      icon: <CarOutlined />,
      accent: '#06B6D4',
    },
    {
      role: 'parent',
      title: t('role.parent'),
      subtitle: t('nav.liveTracker'),
      icon: <TeamOutlined />,
      accent: '#10B981',
    },
  ];
  const activeAccent =
    roleCards.find((c) => c.role === selectedRole)?.accent ?? '#2563EB';

  const handleAutofill = (demo: DemoAccount) => {
    setErrorMsg(null);
    form.setFieldsValue({
      emailOrPhone: demo.emailOrPhone,
      password: demo.password,
    });
  };

  const handleSubmit = async (values: {
    emailOrPhone: string;
    password: string;
  }) => {
    setErrorMsg(null);
    const identifier = values.emailOrPhone.trim();
    const isDemoPreset = DEMO_ACCOUNTS.some(
      (a) =>
        a.role === selectedRole &&
        a.emailOrPhone.toLowerCase() === identifier.toLowerCase() &&
        a.password === values.password,
    );

    if (isFirebaseConfigured && identifier.includes('@') && !isDemoPreset) {
      setSubmitting(true);
      try {
        const profile = await signInUser(identifier, values.password);
        loginWithFirebaseProfile(profile);
        navigate(resolvePostLoginRoute(profile.role), { replace: true });
        return;
      } catch (err) {
        const fallbackDemo = loginWithCredentials(
          selectedRole,
          identifier,
          values.password,
        );
        if (fallbackDemo.ok) {
          navigate(resolvePostLoginRoute(selectedRole), { replace: true });
          return;
        }
        const msg =
          err instanceof Error
            ? err.message
            : 'Firebase authentication failed.';
        setErrorMsg(msg);
        return;
      } finally {
        setSubmitting(false);
      }
    }

    const res = loginWithCredentials(
      selectedRole,
      values.emailOrPhone,
      values.password,
    );
    if (res.ok) {
      navigate(resolvePostLoginRoute(selectedRole), { replace: true });
    } else {
      setErrorMsg(res.error ?? 'Authentication failed.');
    }
  };

  return (
    <div className="auth-shell">
      <Card
        variant="borderless"
        className="auth-card elevated-card"
        styles={{ body: { padding: 28 } }}
      >
        <Flex align="center" justify="space-between" wrap="wrap" gap={8}>
          <Space size={10} align="center">
            <div
              className="auth-brand-icon"
              style={{ backgroundColor: activeAccent }}
            >
              <SafetyCertificateOutlined />
            </div>
            <div>
              <Space size={6} align="center">
                <Title level={4} style={{ margin: 0 }}>
                  {SCHOOL_CAMPUS.shortName}
                </Title>
                <Tag
                  color={activeAccent}
                  variant="solid"
                  style={{ marginInlineEnd: 0, fontWeight: 700, fontSize: 10 }}
                >
                  {roleBadgeLabel}
                </Tag>
              </Space>
              <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
                {t('auth.subtitle')}
                {isFirebaseConfigured ? ' · Firebase Sync Ready' : ''}
              </Text>
            </div>
          </Space>
          <PreferenceControls compact />
        </Flex>

        <div className="auth-role-grid">
          {roleCards.map((card) => {
            const active = selectedRole === card.role;
            return (
              <button
                key={card.role}
                type="button"
                className={`auth-role-btn${active ? ' is-active' : ''}`}
                style={{ '--role-accent': card.accent } as React.CSSProperties}
                onClick={() => {
                  setSelectedRole(card.role);
                  setErrorMsg(null);
                  const first = DEMO_ACCOUNTS.find((d) => d.role === card.role);
                  if (first) {
                    form.setFieldsValue({
                      emailOrPhone: first.emailOrPhone,
                      password: first.password,
                    });
                  }
                }}
              >
                <span className="auth-role-icon">{card.icon}</span>
                <span className="auth-role-title">{card.title}</span>
                <span className="auth-role-sub">{card.subtitle}</span>
              </button>
            );
          })}
        </div>

        {errorMsg && (
          <Alert
            type="error"
            showIcon
            title={errorMsg}
            style={{ marginBottom: 14 }}
          />
        )}

        <Form
          form={form}
          layout="vertical"
          onFinish={handleSubmit}
          initialValues={{
            emailOrPhone: roleDemos[0]?.emailOrPhone ?? '',
            password: roleDemos[0]?.password ?? '',
          }}
        >
          <Form.Item
            name="emailOrPhone"
            label={t('auth.emailOrPhone')}
            rules={[
              { required: true, message: 'Enter registered email or phone' },
            ]}
          >
            <Input
              size="large"
              prefix={<UserOutlined />}
              placeholder="name@vidyaniketan.edu.in"
            />
          </Form.Item>

          <Form.Item
            name="password"
            label={t('auth.password')}
            rules={[{ required: true, message: 'Enter password' }]}
          >
            <Input.Password
              size="large"
              prefix={<LockOutlined />}
              placeholder="Enter password"
            />
          </Form.Item>

          <Flex
            justify="space-between"
            align="center"
            style={{ marginBottom: 14 }}
          >
            <Text type="secondary" style={{ fontSize: 12 }}>
              {t('auth.rbacHint')}
            </Text>
            <Link to="/forgot-password" style={{ fontSize: 13 }}>
              {t('auth.forgotPassword')}
            </Link>
          </Flex>

          <Button
            type="primary"
            htmlType="submit"
            size="large"
            block
            loading={submitting}
            icon={<LoginOutlined />}
            style={{
              height: 46,
              fontWeight: 600,
              backgroundColor:
                roleCards.find((c) => c.role === selectedRole)?.accent ??
                '#2563EB',
              borderColor:
                roleCards.find((c) => c.role === selectedRole)?.accent ??
                '#2563EB',
            }}
          >
            {t('auth.signIn')} ({t(`role.${selectedRole}`)})
          </Button>
          <div style={{ textAlign: 'center', marginTop: 10 }}>
            <Link to="/landing" style={{ fontSize: 12 }}>
              ← Back to Editorial Overview
            </Link>
          </div>
        </Form>

        <Divider style={{ margin: '18px 0 12px' }}>
          <Text type="secondary" style={{ fontSize: 11 }}>
            {t('auth.autofillTitle')} ({t(`role.${selectedRole}`)})
          </Text>
        </Divider>

        <Space orientation="vertical" size={8} style={{ width: '100%' }}>
          {roleDemos.map((demo) => (
            <Button
              key={demo.userId}
              size="middle"
              block
              icon={<ThunderboltOutlined style={{ color: activeAccent }} />}
              style={{
                borderColor: activeAccent,
                color: activeAccent,
                fontWeight: 600,
              }}
              onClick={() => handleAutofill(demo)}
            >
              Autofill: {demo.label}
            </Button>
          ))}
        </Space>
      </Card>
    </div>
  );
}
