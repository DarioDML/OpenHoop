import type { ReactElement } from 'react';

import { useT } from '@/i18n/useT';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { AboutPanel } from '@/ui/settings/AboutPanel';

export default function AboutScreen(): ReactElement {
  const { t } = useT();
  return (
    <SettingsPage title={t('settings.about')} testID="help-about">
      <AboutPanel />
    </SettingsPage>
  );
}
