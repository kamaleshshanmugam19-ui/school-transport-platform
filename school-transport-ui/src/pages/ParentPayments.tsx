import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  CreditCardOutlined,
  DownloadOutlined,
  FileTextOutlined,
  PrinterOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Col,
  Divider,
  Flex,
  Row,
  Segmented,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BackendHealthBadge } from '../components/BackendHealthBadge';
import { ParentLayout } from '../components/ParentLayout';
import {
  DigitalReceiptModal,
  RazorpayCheckoutModal,
} from '../components/RazorpayCheckoutModal';
import { FEE_PLANS, SCHOOL_CAMPUS } from '../data/mockData';
import {
  finalizeFeePaymentPersistence,
  type BackendPaymentOrderContext,
} from '../services/paymentService';
import { useT, useTransportStore } from '../store/useTransportStore';
import type {
  BillingCycle,
  PaymentMethod,
  PaymentRecord,
} from '../types/transport';

const { Title, Text } = Typography;

export function ParentPayments() {
  const t = useT();
  const { message } = AntdApp.useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const session = useTransportStore((s) => s.session);
  const schools = useTransportStore((s) => s.schools);
  const buses = useTransportStore((s) => s.buses);
  const students = useTransportStore((s) => s.students);
  const payments = useTransportStore((s) => s.payments);
  const selectedStudentId = useTransportStore((s) => s.selectedParentStudentId);
  const billingCycle = useTransportStore((s) => s.selectedBillingCycle);

  const setSelectedBillingCycle = useTransportStore(
    (s) => s.setSelectedBillingCycle,
  );
  const processRazorpayPayment = useTransportStore(
    (s) => s.processRazorpayPayment,
  );
  const mergeRemotePayments = useTransportStore((s) => s.mergeRemotePayments);

  const [dismissedAutoPay, setDismissedAutoPay] = useState(false);
  const [manualCheckoutTarget, setManualCheckoutTarget] = useState<{
    paymentId?: string;
    billingPeriod: string;
    amountInr?: number;
  } | null>(null);
  const [receiptRecord, setReceiptRecord] = useState<PaymentRecord | null>(
    null,
  );

  const activeStudentId = session?.studentId ?? selectedStudentId;
  const student = useMemo(
    () => students.find((s) => s.id === activeStudentId) ?? students[0],
    [students, activeStudentId],
  );
  const bus = useMemo(
    () => buses.find((b) => b.id === student.busId) ?? buses[0],
    [buses, student.busId],
  );
  const school = useMemo(
    () => schools.find((s) => s.id === bus.schoolId) ?? schools[0],
    [schools, bus.schoolId],
  );

  const studentPayments = useMemo(
    () => payments.filter((p) => p.studentId === student.id),
    [payments, student.id],
  );

  const dueInvoice = useMemo(
    () =>
      studentPayments.find(
        (p) =>
          p.status === 'pending' ||
          p.status === 'overdue' ||
          p.status === 'failed',
      ) ?? null,
    [studentPayments],
  );

  const latestPaidRecord = useMemo(
    () => studentPayments.find((p) => p.status === 'paid') ?? null,
    [studentPayments],
  );

  const wantsAutoCheckout =
    searchParams.get('pay') === '1' && !dismissedAutoPay && Boolean(dueInvoice);
  const checkoutTarget = useMemo(() => {
    if (manualCheckoutTarget) return manualCheckoutTarget;
    if (wantsAutoCheckout && dueInvoice) {
      return {
        paymentId: dueInvoice.id,
        billingPeriod: dueInvoice.billingPeriod,
        amountInr: dueInvoice.amountInr,
      };
    }
    return null;
  }, [manualCheckoutTarget, wantsAutoCheckout, dueInvoice]);

  const handleCloseCheckout = useCallback(() => {
    setManualCheckoutTarget(null);
    setDismissedAutoPay(true);
    if (searchParams.has('pay')) {
      const next = new URLSearchParams(searchParams);
      next.delete('pay');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const currentPlan = FEE_PLANS[billingCycle];

  const handleCheckoutComplete = useCallback(
    (
      method: PaymentMethod,
      simulateFailure = false,
      externalPaymentId?: string,
      backendOrder?: BackendPaymentOrderContext,
    ) => {
      const activeTarget = checkoutTarget;
      const res = processRazorpayPayment({
        paymentId: activeTarget?.paymentId,
        studentId: student.id,
        cycle: billingCycle,
        method,
        simulateFailure,
        externalTransactionId: externalPaymentId,
        amountOverrideInr: activeTarget?.amountInr,
      });
      handleCloseCheckout();

      if (res.ok && res.record) {
        const localRecord = res.record;
        setReceiptRecord(localRecord);
        void message.success(
          `Payment successful via Razorpay Test Mode! Receipt ${localRecord.receiptId}`,
        );
        void finalizeFeePaymentPersistence({
          firestoreInput: {
            invoiceId: localRecord.id,
            schoolId: school.id,
            receiptId: localRecord.receiptId,
            studentId: student.id,
            studentName: student.name,
            parentName: student.parentName,
            busId: bus.id,
            busCode: bus.code,
            amount: localRecord.amountInr,
            paymentId: localRecord.transactionId,
            month: localRecord.billingPeriod,
            monthKey: localRecord.monthKey,
            cycle: localRecord.cycle,
            method,
            dueDate: localRecord.dueDate,
          },
          backendContext: backendOrder,
          onFirestoreSaved: (saved) => {
            mergeRemotePayments([saved]);
            setReceiptRecord(saved);
          },
        });
      } else {
        void message.error(res.error ?? 'Payment failed.');
      }
    },
    [
      checkoutTarget,
      processRazorpayPayment,
      student.id,
      student.name,
      student.parentName,
      billingCycle,
      handleCloseCheckout,
      school.id,
      bus.id,
      bus.code,
      mergeRemotePayments,
      message,
    ],
  );

  const handleDownloadDirectReceipt = useCallback((rec: PaymentRecord) => {
    const paidDateStr = rec.paidAt
      ? new Date(rec.paidAt).toLocaleString('en-IN')
      : '—';
    const lines = [
      `${SCHOOL_CAMPUS.name} - DIGITAL TRANSPORT FEE RECEIPT`,
      `====================================================`,
      `Receipt ID:     ${rec.receiptId}`,
      `Payment ID:     ${rec.transactionId}`,
      `Student ID:     ${rec.studentId}`,
      `Student Name:   ${rec.studentName}`,
      `Assigned Bus:   ${rec.busCode} (${rec.busId})`,
      `Billing Month:  ${rec.billingPeriod}`,
      `Payment Method: ${rec.method ?? 'UPI'}`,
      `Payment Date:   ${paidDateStr}`,
      `Amount Paid:    INR ${rec.amountInr.toLocaleString('en-IN')}`,
      `Status:         PAID`,
    ].join('\n');
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rec.receiptId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const columns = useMemo<ColumnsType<PaymentRecord>>(
    () => [
      {
        title: 'Date',
        key: 'date',
        render: (_, rec) => (
          <Text style={{ fontSize: 12 }}>
            {rec.paidAt
              ? new Date(rec.paidAt).toLocaleDateString('en-IN')
              : `Due ${rec.dueDate}`}
          </Text>
        ),
      },
      {
        title: 'Billing Period',
        dataIndex: 'billingPeriod',
        key: 'billingPeriod',
        render: (period: string, rec) => (
          <div>
            <Text strong>{period}</Text>
            <div>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {rec.cycle === 'yearly' ? 'Annual Plan' : 'Monthly Plan'} ·{' '}
                {rec.busCode}
              </Text>
            </div>
          </div>
        ),
      },
      {
        title: 'Amount (₹)',
        dataIndex: 'amountInr',
        key: 'amountInr',
        render: (amt: number) => (
          <Text strong>₹{amt.toLocaleString('en-IN')}</Text>
        ),
      },
      {
        title: 'Status',
        dataIndex: 'status',
        key: 'status',
        render: (status: PaymentRecord['status']) => (
          <Tag
            color={
              status === 'paid'
                ? 'success'
                : status === 'pending'
                  ? 'gold'
                  : 'error'
            }
            variant="filled"
          >
            {status.toUpperCase()}
          </Tag>
        ),
      },
      {
        title: 'Transaction ID',
        dataIndex: 'transactionId',
        key: 'transactionId',
        render: (tx: string) => <code>{tx}</code>,
      },
      {
        title: 'Action',
        key: 'action',
        render: (_, rec) =>
          rec.status === 'paid' ? (
            <Button
              size="small"
              icon={<FileTextOutlined />}
              onClick={() => setReceiptRecord(rec)}
            >
              Digital Receipt
            </Button>
          ) : (
            <Button
              type="primary"
              size="small"
              icon={<CreditCardOutlined />}
              onClick={() =>
                setManualCheckoutTarget({
                  paymentId: rec.id,
                  billingPeriod: rec.billingPeriod,
                  amountInr: rec.amountInr,
                })
              }
            >
              {t('parent.payNow')}
            </Button>
          ),
      },
    ],
    [t],
  );

  return (
    <ParentLayout>
      <div className="parent-container">
        <Flex
          align="center"
          justify="space-between"
          wrap="wrap"
          gap={12}
          style={{ marginBottom: 16 }}
        >
          <div>
            <Space size={8} align="center" wrap>
              <Link to="/parent">
                <Button size="small" icon={<ArrowLeftOutlined />}>
                  {t('nav.liveTracker')}
                </Button>
              </Link>
              <SafetyCertificateOutlined
                style={{ fontSize: 20, color: '#1677ff' }}
              />
              <Title level={4} style={{ margin: 0 }}>
                {t('parent.feesTitle')}
              </Title>
            </Space>
            <div>
              <Text type="secondary" style={{ fontSize: 13 }}>
                {school.name} · {student.name} ({student.grade}) · {bus.code}
              </Text>
            </div>
          </div>
          <BackendHealthBadge />
        </Flex>

        {dueInvoice ? (
          <Alert
            type={dueInvoice.status === 'overdue' ? 'error' : 'warning'}
            showIcon
            style={{ marginBottom: 16, borderRadius: 12 }}
            title={`₹${dueInvoice.amountInr.toLocaleString('en-IN')} (${dueInvoice.billingPeriod})`}
            description={`Due by ${dueInvoice.dueDate} for ${student.name} (${bus.code}).`}
            action={
              <Button
                type="primary"
                onClick={() =>
                  setManualCheckoutTarget({
                    paymentId: dueInvoice.id,
                    billingPeriod: dueInvoice.billingPeriod,
                    amountInr: dueInvoice.amountInr,
                  })
                }
              >
                {t('parent.payNow')}
              </Button>
            }
          />
        ) : (
          <Alert
            type="success"
            showIcon
            icon={<CheckCircleOutlined />}
            style={{ marginBottom: 16, borderRadius: 12 }}
            title="All Transport Fee Dues Cleared"
            description="Your child's transport pass is active with zero pending balance."
          />
        )}

        <Row gutter={[16, 16]}>
          <Col xs={24} lg={9}>
            <Card
              variant="borderless"
              className="elevated-card"
              title="Transport Fee Plan (₹ INR)"
              extra={
                <Segmented<BillingCycle>
                  size="small"
                  value={billingCycle}
                  onChange={setSelectedBillingCycle}
                  options={[
                    { label: 'Monthly', value: 'monthly' },
                    { label: 'Yearly', value: 'yearly' },
                  ]}
                />
              }
              styles={{ body: { padding: 20 } }}
            >
              <div style={{ marginBottom: 12 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {currentPlan.title}
                </Text>
                <div className="eta-big-number" style={{ marginTop: 4 }}>
                  ₹{currentPlan.totalInr.toLocaleString('en-IN')}
                  <Text
                    type="secondary"
                    style={{ fontSize: 13, fontWeight: 500, marginLeft: 6 }}
                  >
                    /{billingCycle === 'monthly' ? 'month' : 'year'}
                  </Text>
                </div>
                {currentPlan.savingsNote && (
                  <Tag color="success" variant="filled" style={{ marginTop: 6 }}>
                    {currentPlan.savingsNote}
                  </Tag>
                )}
              </div>

              <Divider style={{ margin: '12px 0' }} />

              <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                {currentPlan.breakdown.map((item) => (
                  <Flex key={item.label} justify="space-between">
                    <Text type="secondary" style={{ fontSize: 13 }}>
                      {item.label}
                    </Text>
                    <Text strong style={{ fontSize: 13 }}>
                      ₹{item.amountInr.toLocaleString('en-IN')}
                    </Text>
                  </Flex>
                ))}
              </Space>

              <Button
                type="primary"
                size="large"
                block
                icon={<CreditCardOutlined />}
                style={{ marginTop: 18, height: 46, fontWeight: 600 }}
                onClick={() =>
                  setManualCheckoutTarget({
                    paymentId: dueInvoice?.id,
                    billingPeriod:
                      dueInvoice?.billingPeriod ??
                      (billingCycle === 'yearly'
                        ? 'AY 2026–27 (Annual)'
                        : 'Dec 2026'),
                    amountInr: dueInvoice?.amountInr ?? currentPlan.totalInr,
                  })
                }
              >
                {t('parent.payRazorpay')}
              </Button>
            </Card>

            {latestPaidRecord && (
              <Card
                variant="borderless"
                className="elevated-card"
                style={{
                  marginTop: 16,
                  borderLeft: '3px solid #10B981',
                }}
                title={
                  <Space size={8}>
                    <CheckCircleOutlined style={{ color: '#10B981' }} />
                    <span>Digital Fee Receipt</span>
                    <Tag color="success" variant="filled" style={{ marginInlineEnd: 0 }}>
                      {t('payment.paidStatus')}
                    </Tag>
                  </Space>
                }
                styles={{ body: { padding: 16 } }}
              >
                <Space orientation="vertical" size={6} style={{ width: '100%' }}>
                  <Flex justify="space-between">
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Receipt ID
                    </Text>
                    <Text strong style={{ fontSize: 12 }}>
                      {latestPaidRecord.receiptId}
                    </Text>
                  </Flex>
                  <Flex justify="space-between">
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Payment ID
                    </Text>
                    <code style={{ fontSize: 11 }}>
                      {latestPaidRecord.transactionId}
                    </code>
                  </Flex>
                  <Flex justify="space-between">
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Period / Bus
                    </Text>
                    <Text style={{ fontSize: 12 }}>
                      {latestPaidRecord.billingPeriod} · {latestPaidRecord.busCode}
                    </Text>
                  </Flex>
                  <Flex justify="space-between">
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Amount Paid
                    </Text>
                    <Text strong style={{ fontSize: 14, color: '#10B981' }}>
                      ₹{latestPaidRecord.amountInr.toLocaleString('en-IN')} INR
                    </Text>
                  </Flex>
                  <Flex gap={8} style={{ marginTop: 8 }} wrap="wrap">
                    <Button
                      size="small"
                      icon={<DownloadOutlined />}
                      onClick={() =>
                        handleDownloadDirectReceipt(latestPaidRecord)
                      }
                    >
                      {t('payment.downloadReceipt')}
                    </Button>
                    <Button
                      size="small"
                      icon={<PrinterOutlined />}
                      onClick={() => window.print()}
                    >
                      {t('payment.printReceipt')}
                    </Button>
                    <Button
                      size="small"
                      type="primary"
                      ghost
                      icon={<FileTextOutlined />}
                      onClick={() => setReceiptRecord(latestPaidRecord)}
                    >
                      {t('payment.viewReceipt')}
                    </Button>
                  </Flex>
                </Space>
              </Card>
            )}
          </Col>

          <Col xs={24} lg={15}>
            <Card
              variant="borderless"
              className="elevated-card"
              title="Payment History & Digital Receipts"
              styles={{ body: { padding: 14 } }}
            >
              <Table
                rowKey="id"
                size="small"
                dataSource={studentPayments}
                columns={columns}
                pagination={{ pageSize: 10 }}
              />
            </Card>
          </Col>
        </Row>

        <RazorpayCheckoutModal
          open={Boolean(checkoutTarget)}
          studentId={student.id}
          studentName={student.name}
          parentName={student.parentName}
          parentEmail={student.parentEmail}
          parentPhone={student.parentPhone}
          busId={bus.id}
          busCode={bus.code}
          schoolName={school.name}
          cycle={billingCycle}
          billingPeriod={checkoutTarget?.billingPeriod ?? 'Dec 2026'}
          amountInr={checkoutTarget?.amountInr}
          onCancel={handleCloseCheckout}
          onPay={(method, simFail, extId, backendOrder) =>
            handleCheckoutComplete(method, simFail, extId, backendOrder)
          }
        />

        <DigitalReceiptModal
          record={receiptRecord}
          onClose={() => setReceiptRecord(null)}
        />
      </div>
    </ParentLayout>
  );
}
