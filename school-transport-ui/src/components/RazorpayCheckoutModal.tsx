import {
  BankOutlined,
  CheckCircleFilled,
  CreditCardOutlined,
  DownloadOutlined,
  LockOutlined,
  PrinterOutlined,
  QrcodeOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Descriptions,
  Divider,
  Flex,
  Input,
  Modal,
  Select,
  Space,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { memo, useCallback, useRef, useState } from 'react';
import { FEE_PLANS, SCHOOL_CAMPUS } from '../data/mockData';
import {
  getRazorpayKeyConfig,
  openRazorpayCheckout,
  type BackendPaymentOrderContext,
} from '../services/paymentService';
import { useT } from '../store/useTransportStore';
import type {
  BillingCycle,
  PaymentMethod,
  PaymentRecord,
} from '../types/transport';

const { Title, Text } = Typography;

interface RazorpayCheckoutModalProps {
  open: boolean;
  studentId?: string;
  studentName: string;
  parentName: string;
  parentEmail?: string;
  parentPhone?: string;
  busId?: string;
  busCode: string;
  schoolName?: string;
  cycle: BillingCycle;
  billingPeriod: string;
  amountInr?: number;
  onCancel: () => void;
  onPay: (
    method: PaymentMethod,
    simulateFailure?: boolean,
    externalPaymentId?: string,
    backendOrder?: BackendPaymentOrderContext,
  ) => void;
}

export const RazorpayCheckoutModal = memo(function RazorpayCheckoutModal({
  open,
  studentId = 'stu-01',
  studentName,
  parentName,
  parentEmail,
  parentPhone,
  busId = 'bus-01',
  busCode,
  schoolName = SCHOOL_CAMPUS.name,
  cycle,
  billingPeriod,
  amountInr,
  onCancel,
  onPay,
}: RazorpayCheckoutModalProps) {
  const t = useT();
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [upiId, setUpiId] = useState('success@razorpay');
  const [bank, setBank] = useState('HDFC Bank (Test)');
  const [launchingSdk, setLaunchingSdk] = useState(false);
  const [sdkWarning, setSdkWarning] = useState<string | null>(null);
  const pendingBackendOrderRef = useRef<BackendPaymentOrderContext | undefined>(
    undefined,
  );

  const plan = FEE_PLANS[cycle];
  const payableInr =
    typeof amountInr === 'number' && amountInr > 0 ? amountInr : plan.totalInr;
  const payablePaise = Math.round(payableInr * 100);
  const keyConfig = getRazorpayKeyConfig();

  const handleOpenRealRazorpay = useCallback(async () => {
    setSdkWarning(null);
    setLaunchingSdk(true);
    try {
      const result = await openRazorpayCheckout({
        studentId,
        studentName,
        parentName,
        parentEmail,
        parentPhone,
        busId,
        busCode,
        amountInr: payableInr,
        month: billingPeriod,
        schoolName,
        onSuccess: (paymentId, backendOrder) => {
          setLaunchingSdk(false);
          const resolvedOrder = backendOrder ?? pendingBackendOrderRef.current;
          pendingBackendOrderRef.current = undefined;
          onPay(method, false, paymentId, resolvedOrder);
        },
        onDismiss: () => {
          setLaunchingSdk(false);
        },
        onError: (reason) => {
          setLaunchingSdk(false);
          setSdkWarning(reason);
        },
      });
      if (result.backendOrder) {
        pendingBackendOrderRef.current = result.backendOrder;
      }
      if (!result.launched) {
        setLaunchingSdk(false);
        setSdkWarning(
          result.warning ?? t('payment.missingKeyNotice'),
        );
      }
    } catch {
      setLaunchingSdk(false);
      setSdkWarning(t('payment.missingKeyNotice'));
    }
  }, [
    studentId,
    studentName,
    parentName,
    parentEmail,
    parentPhone,
    busId,
    busCode,
    payableInr,
    billingPeriod,
    schoolName,
    onPay,
    method,
    t,
  ]);

  return (
    <Modal
      open={open}
      onCancel={onCancel}
      footer={null}
      width={440}
      title={null}
      styles={{ body: { padding: 0 } }}
    >
      <div className="rzp-header">
        <Flex justify="space-between" align="flex-start">
          <div>
            <Space size={6}>
              <SafetyCertificateOutlined />
              <Text strong style={{ color: '#fff', fontSize: 15 }}>
                {SCHOOL_CAMPUS.name}
              </Text>
            </Space>
            <div>
              <Text style={{ color: '#cbd5e1', fontSize: 12 }}>
                {studentName} · {busCode} · {billingPeriod}
              </Text>
            </div>
          </div>
          <Tag color="gold" variant="solid" style={{ marginInlineEnd: 0 }}>
            TEST MODE
          </Tag>
        </Flex>

        <div style={{ marginTop: 14 }}>
          <Text style={{ color: '#94a3b8', fontSize: 11 }}>PAYABLE AMOUNT</Text>
          <div style={{ color: '#ffffff', fontSize: 28, fontWeight: 800 }}>
            ₹{payableInr.toLocaleString('en-IN')}
          </div>
          <Text style={{ color: '#cbd5e1', fontSize: 11 }}>
            {payablePaise.toLocaleString('en-IN')} paise · INR
          </Text>
        </div>
      </div>

      <div style={{ padding: 20 }}>
        <Alert
          type={sdkWarning || !keyConfig.isConfigured ? 'warning' : 'info'}
          showIcon
          style={{ marginBottom: 14 }}
          title={
            keyConfig.isConfigured
              ? 'Razorpay Checkout Test SDK Ready'
              : 'Razorpay Key Placeholder Fallback Active'
          }
          description={
            <Text style={{ fontSize: 11 }}>
              {sdkWarning ? (
                sdkWarning
              ) : keyConfig.isConfigured ? (
                <>
                  Key: <code>{keyConfig.keyId}</code> · Opens Razorpay Checkout in INR
                </>
              ) : (
                t('payment.missingKeyNotice')
              )}
            </Text>
          }
        />

        <Tabs
          activeKey={method}
          onChange={(k) => setMethod(k as PaymentMethod)}
          items={[
            {
              key: 'UPI',
              label: (
                <span>
                  <QrcodeOutlined /> UPI
                </span>
              ),
              children: (
                <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    Enter test VPA (<code>success@razorpay</code>)
                  </Text>
                  <Input
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="success@razorpay"
                  />
                </Space>
              ),
            },
            {
              key: 'Card',
              label: (
                <span>
                  <CreditCardOutlined /> Card
                </span>
              ),
              children: (
                <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                  <Input
                    readOnly
                    value="4111 •••• •••• 1111"
                    suffix="Test Visa"
                  />
                  <Flex gap={8}>
                    <Input readOnly value="12/29" />
                    <Input readOnly value="999" />
                    <Input readOnly value={parentName} />
                  </Flex>
                </Space>
              ),
            },
            {
              key: 'NetBanking',
              label: (
                <span>
                  <BankOutlined /> NetBanking
                </span>
              ),
              children: (
                <Select
                  style={{ width: '100%' }}
                  value={bank}
                  onChange={setBank}
                  options={[
                    { value: 'HDFC Bank (Test)', label: 'HDFC Bank (Test)' },
                    { value: 'ICICI Bank (Test)', label: 'ICICI Bank (Test)' },
                    { value: 'SBI NetBanking (Test)', label: 'SBI NetBanking (Test)' },
                  ]}
                />
              ),
            },
          ]}
        />

        <Divider style={{ margin: '16px 0 12px' }} />

        <Space orientation="vertical" size={8} style={{ width: '100%' }}>
          <Button
            type="primary"
            size="large"
            block
            icon={<LockOutlined />}
            loading={launchingSdk}
            style={{ height: 44, fontWeight: 700 }}
            onClick={() => void handleOpenRealRazorpay()}
          >
            {t('payment.launchRazorpay')} · ₹{payableInr.toLocaleString('en-IN')}
          </Button>
          <Button
            size="large"
            block
            icon={<CheckCircleFilled style={{ color: '#10B981' }} />}
            style={{
              height: 42,
              fontWeight: 600,
              borderColor: '#10B981',
              color: '#10B981',
            }}
            onClick={() => {
              const ctx = pendingBackendOrderRef.current;
              pendingBackendOrderRef.current = undefined;
              onPay(method, false, undefined, ctx);
            }}
          >
            {t('payment.simulateTest')} (₹{payableInr.toLocaleString('en-IN')})
          </Button>
          <Button danger block onClick={() => onPay(method, true)}>
            Simulate Test Payment Failure
          </Button>
        </Space>
      </div>
    </Modal>
  );
});

interface DigitalReceiptModalProps {
  record: PaymentRecord | null;
  onClose: () => void;
}

export const DigitalReceiptModal = memo(function DigitalReceiptModal({
  record,
  onClose,
}: DigitalReceiptModalProps) {
  const t = useT();
  if (!record) return null;

  const plan = FEE_PLANS[record.cycle];
  const paidDateStr = record.paidAt
    ? new Date(record.paidAt).toLocaleString('en-IN')
    : '—';

  const handleDownloadTxt = () => {
    const lines = [
      `${SCHOOL_CAMPUS.name} - DIGITAL TRANSPORT FEE RECEIPT`,
      `====================================================`,
      `Receipt ID:     ${record.receiptId}`,
      `Transaction ID: ${record.transactionId}`,
      `Student Name:   ${record.studentName}`,
      `Parent Name:    ${record.parentName}`,
      `Assigned Bus:   ${record.busCode}`,
      `Billing Period: ${record.billingPeriod} (${record.cycle.toUpperCase()})`,
      `Payment Method: ${record.method ?? 'UPI'}`,
      `Payment Date:   ${paidDateStr}`,
      `Amount Paid:    INR ${record.amountInr.toLocaleString('en-IN')}`,
      `Status:         PAID`,
    ].join('\n');

    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${record.receiptId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal
      open={Boolean(record)}
      onCancel={onClose}
      width={520}
      title={
        <Space size={8}>
          <CheckCircleFilled style={{ color: '#16a34a' }} />
          <span>Digital Transport Fee Receipt</span>
        </Space>
      }
      footer={[
        <Button
          key="download"
          icon={<DownloadOutlined />}
          onClick={handleDownloadTxt}
        >
          {t('payment.downloadReceipt')}
        </Button>,
        <Button
          key="print"
          type="primary"
          icon={<PrinterOutlined />}
          onClick={() => window.print()}
        >
          {t('payment.printReceipt')}
        </Button>,
      ]}
    >
      <div className="receipt-sheet">
        <Flex justify="space-between" align="flex-start" wrap="wrap" gap={8}>
          <div>
            <Title level={5} style={{ margin: 0 }}>
              {SCHOOL_CAMPUS.name}
            </Title>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {SCHOOL_CAMPUS.address}
            </Text>
          </div>
          <Tag color="success" variant="solid">
            PAID
          </Tag>
        </Flex>

        <Divider style={{ margin: '12px 0' }} />

        <Descriptions column={1} size="small">
          <Descriptions.Item label="Receipt ID">
            <Text strong>{record.receiptId}</Text>
          </Descriptions.Item>
          <Descriptions.Item label="Transaction ID">
            <code>{record.transactionId}</code>
          </Descriptions.Item>
          <Descriptions.Item label="Student Name">
            {record.studentName}
          </Descriptions.Item>
          <Descriptions.Item label="Parent / Guardian">
            {record.parentName}
          </Descriptions.Item>
          <Descriptions.Item label="Bus Number">
            <Tag color="blue" variant="filled">
              {record.busCode}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label="Billing Period">
            {record.billingPeriod} ({plan.title})
          </Descriptions.Item>
          <Descriptions.Item label="Payment Method">
            {record.method ?? 'UPI'} (Razorpay Test Mode)
          </Descriptions.Item>
          <Descriptions.Item label="Payment Timestamp">
            {paidDateStr}
          </Descriptions.Item>
        </Descriptions>

        <Divider style={{ margin: '12px 0' }} />

        <Space orientation="vertical" size={4} style={{ width: '100%' }}>
          {plan.breakdown.map((item) => (
            <Flex key={item.label} justify="space-between">
              <Text type="secondary" style={{ fontSize: 12 }}>
                {item.label}
              </Text>
              <Text style={{ fontSize: 12 }}>
                ₹{item.amountInr.toLocaleString('en-IN')}
              </Text>
            </Flex>
          ))}
          <Flex
            justify="space-between"
            style={{
              marginTop: 8,
              paddingTop: 8,
              borderTop: '1px dashed #cbd5e1',
            }}
          >
            <Text strong style={{ fontSize: 15 }}>
              Total Amount Paid
            </Text>
            <Text strong style={{ fontSize: 16, color: '#16a34a' }}>
              ₹{record.amountInr.toLocaleString('en-IN')}
            </Text>
          </Flex>
        </Space>
      </div>
    </Modal>
  );
});
