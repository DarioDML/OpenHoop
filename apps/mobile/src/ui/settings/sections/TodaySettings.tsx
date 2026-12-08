import { useState } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { isCustomLayout, previousLayoutPatch } from '@/data/layoutRestore';
import { STEALTH_METRICS, withMetricHidden, withStealthEnabled, type StealthMetric } from '@/data/stealth';
import { termName, type TermId } from '@/data/termNames';
import { useT } from '@/i18n/useT';
import { ToggleChip } from '@/ui/ToggleChip';
import { spacing } from '@/ui/theme';

import { SettingsGroup, type SettingBindings, type SettingFilter } from '../SettingRowView';

const STEALTH_TERM: Readonly<Record<StealthMetric, TermId>> = { readiness: 'readiness', sleepScore: 'sleepScore', load: 'load', stress: 'stress' };

export function TodaySettings({ show }: { show: SettingFilter }) {
  const { t } = useT();
  const { userData, updateUserData } = useAppData();
  const stealth = userData.stealthMode;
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
    stealthMode: {
      kind: 'toggle',
      on: stealth.enabled,
      onChange: (on) => void updateUserData({ stealthMode: withStealthEnabled(stealth, on) }),
      controlTestID: 'you-stealth-mode',
      extra: stealth.enabled ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }} testID="stealth-metrics">
          {STEALTH_METRICS.map((metric) => (
            <ToggleChip
              key={metric}
              label={termName(STEALTH_TERM[metric], t)}
              value={stealth.hidden.includes(metric)}
              onChange={(hidden) => void updateUserData({ stealthMode: withMetricHidden(stealth, metric, hidden) })}
              testID={`stealth-metric-${metric}`}
            />
          ))}
        </View>
      ) : undefined,
    },
  };

  return <SettingsGroup section="today" show={show} bindings={bindings} />;
}
