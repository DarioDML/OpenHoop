import type { ReactElement } from 'react';

import { useT } from '@/i18n/useT';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { SupportPanel } from '@/ui/settings/SupportPanel';

export default function SupportScreen(): ReactElement {
  const { t } = useT();
  return (
    <SettingsPage title={t('aboutx.support')} testID="help-support">
      <SupportPanel />
    </SettingsPage>
  );
}
