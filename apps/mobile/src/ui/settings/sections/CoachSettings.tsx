import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';

import { SettingsGroup, type SettingBindings, type SettingFilter } from '../SettingRowView';

export function CoachSettings({ show }: { show: SettingFilter }) {
  const { t } = useT();
  const { userData, updateUserData } = useAppData();
  const prefs = userData.coach;

  const bindings: SettingBindings = {
    coachEnabled: {
      kind: 'toggle',
      on: prefs.enabled,
      onChange: (enabled) => void updateUserData({ coach: { ...prefs, enabled } }),
      sub: prefs.enabled ? t('coach.settings.enabledOn') : t('coach.settings.enabledOff'),
      controlTestID: 'you-coach-enabled',
    },
    coachMemory: { kind: 'info', value: prefs.memory ? t('appSettings.integrations.on') : t('appSettings.integrations.off') },
  };

  return <SettingsGroup section="coach" show={show} bindings={bindings} />;
}
