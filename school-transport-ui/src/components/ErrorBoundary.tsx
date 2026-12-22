import { ReloadOutlined, WarningOutlined } from '@ant-design/icons';
import { Button, Card, Result, Space, Typography } from 'antd';
import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

const { Text } = Typography;

interface ErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  compact?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/** Isolates widget or route crashes so the rest of the Transport Control Tower remains responsive. */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Unexpected rendering error',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Transport UI ErrorBoundary caught error:', error, info);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { title = 'Something went wrong in this view', compact = false } =
      this.props;

    if (compact) {
      return (
        <Card
          size="small"
          styles={{ body: { padding: 16, textAlign: 'center' } }}
        >
          <Space orientation="vertical" size={8}>
            <WarningOutlined style={{ fontSize: 22, color: '#d97706' }} />
            <Text strong>{title}</Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {this.state.errorMessage}
            </Text>
            <Button
              size="small"
              type="primary"
              icon={<ReloadOutlined />}
              onClick={this.handleReset}
            >
              Retry Component
            </Button>
          </Space>
        </Card>
      );
    }

    return (
      <div
        style={{
          minHeight: '55vh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
        }}
      >
        <Result
          status="error"
          title={title}
          subTitle={this.state.errorMessage}
          extra={[
            <Button
              key="retry"
              type="primary"
              icon={<ReloadOutlined />}
              onClick={this.handleReset}
            >
              Try Again
            </Button>,
            <Button key="reload" onClick={() => window.location.reload()}>
              Reload Page
            </Button>,
          ]}
        />
      </div>
    );
  }
}
