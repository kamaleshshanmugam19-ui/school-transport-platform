import { MoonOutlined, SunOutlined } from '@ant-design/icons';
import { Button, Segmented, Space, Tooltip } from 'antd';
import { memo } from 'react';
import type { Language } from '../i18n/translations';
import { useT, useTransportStore } from '../store/useTransportStore';

interface PreferenceControlsProps {
  compact?: boolean;
  darkSurface?: boolean;
}

export const PreferenceControls = memo(function PreferenceControls({
  compact = false,
  darkSurface = false,
}: PreferenceControlsProps) {
  const t = useT();
  const language = useTransportStore((s) => s.language);
  const themeMode = useTransportStore((s) => s.themeMode);
  const setLanguage = useTransportStore((s) => s.setLanguage);
  const toggleTheme = useTransportStore((s) => s.toggleTheme);

  const isDark = themeMode === 'dark';

  return (
    <Space size={6} align="center">
      <Segmented<Language>
        size="small"
        value={language}
        onChange={setLanguage}
        options={[
          { label: 'EN', value: 'en' },
          { label: 'தமிழ்', value: 'ta' },
        ]}
      />
      <Tooltip title={isDark ? t('common.theme.light') : t('common.theme.dark')}>
        <Button
          size="small"
          shape={compact ? 'circle' : 'default'}
          type={darkSurface ? 'text' : 'default'}
          icon={
            isDark ? (
              <SunOutlined style={{ color: '#fbbf24' }} />
            ) : (
              <MoonOutlined
                style={{ color: darkSurface ? '#e2e8f0' : undefined }}
              />
            )
          }
          onClick={toggleTheme}
          aria-label={isDark ? t('common.theme.light') : t('common.theme.dark')}
        >
          {!compact && (isDark ? 'Light' : 'Dark')}
        </Button>
      </Tooltip>
    </Space>
  );
});
