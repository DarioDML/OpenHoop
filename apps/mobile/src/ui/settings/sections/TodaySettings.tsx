import { useState } from 'react';

import { useAppData } from '@/data/context';
import { isCustomLayout, previousLayoutPatch } from '@/data/layoutRestore';
import { useT } from '@/i18n/useT';

import { SettingsGroup, type SettingBindings, type SettingFilter } from '../SettingRowView';

export function TodaySettings({ show }: { show: SettingFilter }) {
  const { t } = useT();
  const { userData, updateUserData } = useAppData();
  const [restored, setRestored] = useState(false);
  const restorePatch = previousLayoutPatch(userData);
  const hero = t(userData.homeHero === 'compact' ? 'appSettings.hero.compact' : 'appSettings.hero.classic');
  const restore = async (): Promise<void> => {
    if (restorePatch === null) return;
    setRestored(await updateUserData(restorePatch));
  };

  const bindings: SettingBindings = {
    todayLayout: { kind: 'info', sub: t(isCustomLayout(userData) ? 'appSettings.layoutCustomised' : 'appSettings.layoutDefault', { hero }) },
    restoreLayout: {
      kind: 'press',
      sub: restored ? t('appSettings.restoreLayoutDone') : restorePatch === null ? t('appSettings.restoreLayoutNone') : t('appSettings.restoreLayoutBody'),
      onPress: () => void restore(),
      disabled: restorePatch === null && !restored,
    },
    widgetValues: {
      kind: 'toggle',
      on: userData.widgetValues,
      onChange: (widgetValues) => void updateUserData({ widgetValues }),
      sub: t('home.widgetsValuesBody'),
      controlTestID: 'you-widget-values',
    },
  };

  return <SettingsGroup section="today" show={show} bindings={bindings} />;
}
