import { hiddenMetrics } from '@/data/stealth';
import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { useGeneralSettings } from '@/ui/settings/sections/GeneralSettings';
import { useTodaySettings } from '@/ui/settings/sections/TodaySettings';
import { SettingsGroup, type SettingBindings } from '@/ui/settings/SettingRowView';

export default function DisplayScreen() {
  const { t } = useT();
  const { userData } = useAppData();
  const general = useGeneralSettings();
  const today = useTodaySettings();
  const stealth = userData.stealthMode;
  const hidden = hiddenMetrics(stealth).length;
  const stealthValue = !stealth.enabled
    ? t('stealth.status.off')
    : hidden === 0
      ? t('stealth.status.onNone')
      : hidden === 1
        ? t('stealth.status.onOne')
        : t('stealth.status.on', { count: hidden });
  const bindings: SettingBindings = { ...general.bindings, ...today.bindings, stealthMode: { kind: 'info', value: stealthValue } };
  return (
    <SettingsPage title={t('set.section.display')} testID="you-display">
      <SettingsGroup ids={['units', 'language', 'theme']} bindings={bindings} testID="settings-section-general" />
      <SettingsGroup ids={['todayLayout', 'restoreLayout', 'stealthMode']} title={t('you.display.today')} bindings={bindings} testID="settings-section-today" />
      <SettingsGroup ids={['widgets', 'widgetValues']} title={t('you.display.widgets')} bindings={bindings} testID="settings-section-widgets" />
    </SettingsPage>
  );
}
