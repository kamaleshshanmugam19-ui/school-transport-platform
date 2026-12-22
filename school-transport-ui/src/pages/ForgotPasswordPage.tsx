import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  KeyOutlined,
  LockOutlined,
  MailOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Result,
  Space,
  Steps,
  Typography,
} from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PreferenceControls } from '../components/PreferenceControls';
import { useTransportStore } from '../store/useTransportStore';

const { Title, Text } = Typography;

export function ForgotPasswordPage() {
  const requestPasswordOtp = useTransportStore((s) => s.requestPasswordOtp);
  const verifyOtpAndResetPassword = useTransportStore(
    (s) => s.verifyOtpAndResetPassword,
  );

  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [targetAccount, setTargetAccount] = useState('');
  const [demoOtpHint, setDemoOtpHint] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSendOtp = (values: { emailOrPhone: string }) => {
    setErrorMsg(null);
    const res = requestPasswordOtp(values.emailOrPhone);
    if (res.ok) {
      setTargetAccount(values.emailOrPhone.trim());
      setDemoOtpHint(res.demoOtp ?? '123456');
      setStep(1);
    } else {
      setErrorMsg(res.error ?? 'Failed to send OTP.');
    }
  };

  const handleVerifyReset = (values: {
    otp: string;
    newPassword: string;
    confirmPassword: string;
  }) => {
    setErrorMsg(null);
    if (values.newPassword !== values.confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    const res = verifyOtpAndResetPassword(
      targetAccount,
      values.otp,
      values.newPassword,
    );
    if (res.ok) {
      setStep(2);
    } else {
      setErrorMsg(res.error ?? 'Verification failed.');
    }
  };

  return (
    <div className="auth-shell">
      <Card
        variant="borderless"
        className="auth-card elevated-card"
        styles={{ body: { padding: 28 } }}
      >
        <Space orientation="vertical" size={16} style={{ width: '100%' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <Link to="/login" style={{ fontSize: 13 }}>
                <ArrowLeftOutlined /> Back to Sign In
              </Link>
              <Title level={4} style={{ margin: '8px 0 2px' }}>
                Reset Account Password
              </Title>
              <Text type="secondary" style={{ fontSize: 13 }}>
                Email / Mobile OTP verification flow
              </Text>
            </div>
            <PreferenceControls compact />
          </div>

          <Steps
            size="small"
            current={step}
            items={[
              { title: 'Identify' },
              { title: 'Verify OTP' },
              { title: 'Confirmed' },
            ]}
          />

          {errorMsg && <Alert type="error" showIcon title={errorMsg} />}

          {step === 0 && (
            <Form layout="vertical" onFinish={handleSendOtp}>
              <Form.Item
                name="emailOrPhone"
                label="Registered Email or Mobile Number"
                rules={[
                  {
                    required: true,
                    message: 'Enter your registered email or phone',
                  },
                ]}
              >
                <Input
                  size="large"
                  prefix={<MailOutlined />}
                  placeholder="priya.mehta@gmail.com or +91 98801 44120"
                />
              </Form.Item>
              <Button type="primary" htmlType="submit" size="large" block>
                Send Verification OTP
              </Button>
            </Form>
          )}

          {step === 1 && (
            <Space orientation="vertical" size={12} style={{ width: '100%' }}>
              <Alert
                type="info"
                showIcon
                title={`OTP dispatched to ${targetAccount}`}
                description={`Demo OTP Code: ${demoOtpHint ?? '123456'}`}
              />
              <Form
                layout="vertical"
                onFinish={handleVerifyReset}
                initialValues={{ otp: demoOtpHint ?? '123456' }}
              >
                <Form.Item
                  name="otp"
                  label="6-Digit OTP"
                  rules={[{ required: true, message: 'Enter OTP code' }]}
                >
                  <Input
                    size="large"
                    prefix={<KeyOutlined />}
                    maxLength={6}
                    placeholder="123456"
                  />
                </Form.Item>
                <Form.Item
                  name="newPassword"
                  label="New Password"
                  rules={[
                    {
                      required: true,
                      min: 6,
                      message: 'Password must be at least 6 characters',
                    },
                  ]}
                >
                  <Input.Password
                    size="large"
                    prefix={<LockOutlined />}
                    placeholder="Minimum 6 characters"
                  />
                </Form.Item>
                <Form.Item
                  name="confirmPassword"
                  label="Confirm Password"
                  rules={[
                    { required: true, message: 'Confirm your new password' },
                  ]}
                >
                  <Input.Password
                    size="large"
                    prefix={<LockOutlined />}
                    placeholder="Re-enter new password"
                  />
                </Form.Item>
                <Button type="primary" htmlType="submit" size="large" block>
                  Verify OTP &amp; Update Password
                </Button>
              </Form>
            </Space>
          )}

          {step === 2 && (
            <Result
              status="success"
              icon={<CheckCircleOutlined />}
              title="Password Reset Confirmed"
              subTitle={`Credentials updated for ${targetAccount}. You can now sign in with your new password.`}
              extra={[
                <Link key="login" to="/login">
                  <Button type="primary" size="large">
                    Return to Login
                  </Button>
                </Link>,
              ]}
            />
          )}
        </Space>
      </Card>
    </div>
  );
}
