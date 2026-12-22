import { DownloadOutlined, FileTextOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Col,
  Flex,
  Input,
  Progress,
  Row,
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../components/AdminLayout';
import { DigitalReceiptModal } from '../components/RazorpayCheckoutModal';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useT, useTransportStore } from '../store/useTransportStore';
import type { PaymentRecord, PaymentStatus } from '../types/transport';

const { Title, Text } = Typography;

export function AdminPayments() {
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') ?? '';
  return <AdminPaymentsContent key={initialQuery} initialQuery={initialQuery} />;
}

function AdminPaymentsContent({ initialQuery }: { initialQuery: string }) {
  const t = useT();
  const schools = useTransportStore((s) => s.schools);
  const selectedSchoolId = useTransportStore((s) => s.selectedSchoolId);
  const allBuses = useTransportStore((s) => s.buses);
  const allPayments = useTransportStore((s) => s.payments);

  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [busFilter, setBusFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [paymentSearch, setPaymentSearch] = useState(initialQuery);
  const debouncedPaymentSearch = useDebouncedValue(paymentSearch, 200);
  const [receiptRecord, setReceiptRecord] = useState<PaymentRecord | null>(
    null,
  );

  const activeSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? schools[0],
    [schools, selectedSchoolId],
  );
  const buses = useMemo(
    () => allBuses.filter((b) => b.schoolId === activeSchool.id),
    [allBuses, activeSchool.id],
  );
  const payments = useMemo(
    () => allPayments.filter((p) => p.schoolId === activeSchool.id),
    [allPayments, activeSchool.id],
  );

  const filteredPayments = useMemo(() => {
    const q = debouncedPaymentSearch.trim().toLowerCase();
    return payments.filter((p) => {
      if (monthFilter !== 'all' && p.monthKey !== monthFilter) return false;
      if (busFilter !== 'all' && p.busId !== busFilter) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.studentName.toLowerCase().includes(q) ||
        p.parentName.toLowerCase().includes(q) ||
        p.transactionId.toLowerCase().includes(q) ||
        p.receiptId.toLowerCase().includes(q)
      );
    });
  }, [
    payments,
    monthFilter,
    busFilter,
    statusFilter,
    debouncedPaymentSearch,
  ]);

  const summary = useMemo(() => {
    let paidInr = 0;
    let pendingInr = 0;
    let overdueInr = 0;
    let failedInr = 0;
    filteredPayments.forEach((p) => {
      if (p.status === 'paid') paidInr += p.amountInr;
      else if (p.status === 'pending') pendingInr += p.amountInr;
      else if (p.status === 'overdue') overdueInr += p.amountInr;
      else failedInr += p.amountInr;
    });
    const totalInr = paidInr + pendingInr + overdueInr + failedInr;
    const collectionPct =
      totalInr > 0 ? Math.round((paidInr / totalInr) * 100) : 0;
    return { paidInr, pendingInr, overdueInr, failedInr, collectionPct };
  }, [filteredPayments]);

  const handleExportCsv = () => {
    const header = [
      'School',
      'Receipt ID',
      'Student',
      'Parent',
      'Bus',
      'Billing Period',
      'Amount (INR)',
      'Status',
      'Transaction ID',
      'Due Date',
    ].join(',');
    const rows = filteredPayments.map((p) =>
      [
        `"${activeSchool.shortName}"`,
        p.receiptId,
        `"${p.studentName}"`,
        `"${p.parentName}"`,
        p.busCode,
        `"${p.billingPeriod}"`,
        p.amountInr,
        p.status.toUpperCase(),
        p.transactionId,
        `"${p.dueDate}"`,
      ].join(','),
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fee-report-${activeSchool.code}-${monthFilter}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const columns = useMemo<ColumnsType<PaymentRecord>>(
    () => [
      {
        title: 'Student & Parent',
        key: 'student',
        render: (_, rec) => (
          <div>
            <Text strong>{rec.studentName}</Text>
            <div>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {rec.parentName}
              </Text>
            </div>
          </div>
        ),
      },
      {
        title: 'Bus',
        dataIndex: 'busCode',
        key: 'busCode',
        render: (code: string) => (
          <Tag color="blue" variant="filled">
            {code}
          </Tag>
        ),
      },
      {
        title: 'Billing Period',
        dataIndex: 'billingPeriod',
        key: 'billingPeriod',
        render: (bp: string, rec) => (
          <div>
            <Text>{bp}</Text>
            <div>
              <Text type="secondary" style={{ fontSize: 11 }}>
                Due {rec.dueDate}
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
        render: (status: PaymentStatus) => (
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
        title: 'Receipt',
        key: 'receipt',
        render: (_, rec) =>
          rec.status === 'paid' ? (
            <Button
              size="small"
              icon={<FileTextOutlined />}
              onClick={() => setReceiptRecord(rec)}
            >
              View Receipt
            </Button>
          ) : (
            <Text type="secondary" style={{ fontSize: 12 }}>
              Awaiting payment
            </Text>
          ),
      },
    ],
    [],
  );

  return (
    <AdminLayout>
      <div className="admin-inner-container">
        <Flex
          justify="space-between"
          align="center"
          wrap="wrap"
          gap={12}
          style={{ marginBottom: 16 }}
        >
          <div>
            <Title level={4} style={{ margin: 0 }}>
              {t('nav.paymentReports')}
            </Title>
            <Text type="secondary" style={{ fontSize: 13 }}>
              {activeSchool.name} · Synced with Parent Razorpay Test Mode
            </Text>
          </div>
          <Button
            type="primary"
            icon={<DownloadOutlined />}
            onClick={handleExportCsv}
          >
            {t('admin.exportCsv')}
          </Button>
        </Flex>

        <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
          <Col xs={12} md={6}>
            <Card variant="borderless" className="elevated-card">
              <Statistic
                title="Collected (Paid)"
                value={summary.paidInr}
                prefix="₹"
                styles={{ content: { color: '#16a34a', fontWeight: 700 } }}
              />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card variant="borderless" className="elevated-card">
              <Statistic
                title={t('admin.pendingFees')}
                value={summary.pendingInr}
                prefix="₹"
                styles={{ content: { color: '#d97706', fontWeight: 700 } }}
              />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card variant="borderless" className="elevated-card">
              <Statistic
                title="Overdue / Failed"
                value={summary.overdueInr + summary.failedInr}
                prefix="₹"
                styles={{ content: { color: '#dc2626', fontWeight: 700 } }}
              />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card variant="borderless" className="elevated-card">
              <Text type="secondary" style={{ fontSize: 13 }}>
                Collection Rate
              </Text>
              <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>
                {summary.collectionPct}%
              </div>
              <Progress
                percent={summary.collectionPct}
                size="small"
                showInfo={false}
                strokeColor="#16a34a"
              />
            </Card>
          </Col>
        </Row>

        <Card variant="borderless" className="elevated-card">
          <Flex
            gap={10}
            wrap="wrap"
            style={{ marginBottom: 14 }}
            align="center"
          >
            <Input.Search
              allowClear
              placeholder="Search student, parent, tx, receipt..."
              value={paymentSearch}
              onChange={(e) => setPaymentSearch(e.target.value)}
              style={{ width: 250 }}
            />
            <Space size={6}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                Month:
              </Text>
              <Select
                style={{ width: 150 }}
                value={monthFilter}
                onChange={setMonthFilter}
                options={[
                  { value: 'all', label: 'All Months' },
                  { value: '2026-12', label: 'Dec 2026' },
                  { value: '2026-11', label: 'Nov 2026' },
                  { value: '2026-10', label: 'Oct 2026' },
                ]}
              />
            </Space>

            <Space size={6}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                Bus:
              </Text>
              <Select
                style={{ width: 170 }}
                value={busFilter}
                onChange={setBusFilter}
                options={[
                  { value: 'all', label: 'All Buses' },
                  ...buses.map((b) => ({
                    value: b.id,
                    label: `${b.code}`,
                  })),
                ]}
              />
            </Space>

            <Space size={6}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                Status:
              </Text>
              <Select
                style={{ width: 140 }}
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: 'all', label: 'All Status' },
                  { value: 'paid', label: 'Paid' },
                  { value: 'pending', label: 'Pending' },
                  { value: 'overdue', label: 'Overdue' },
                  { value: 'failed', label: 'Failed' },
                ]}
              />
            </Space>
          </Flex>

          <Table
            rowKey="id"
            size="small"
            dataSource={filteredPayments}
            columns={columns}
            pagination={{ pageSize: 10 }}
          />
        </Card>

        <DigitalReceiptModal
          record={receiptRecord}
          onClose={() => setReceiptRecord(null)}
        />
      </div>
    </AdminLayout>
  );
}
