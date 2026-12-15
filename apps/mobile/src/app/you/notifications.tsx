import { useT } from '@/i18n/useT';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { useNotificationSettings } from '@/ui/settings/sections/NotificationSettings';
import { SettingsGroup } from '@/ui/settings/SettingRowView';

export default function NotificationSettingsScreen() {
  const { t } = useT();
  const kit = useNotificationSettings();
  return (
    <SettingsPage title={t('set.section.notifications')} testID="you-notifications">
      <SettingsGroup ids={['notificationsAllow', 'notificationAmount', 'quietHours']} bindings={kit.bindings} testID="settings-section-notifications" />
      <SettingsGroup ids={['morningDigest', 'syncProblems', 'goalHits', 'appUpdates', 'coachCheckins']} title={t('you.notify.topics')} bindings={kit.bindings} />
      <SettingsGroup ids={['strengthLockScreen', 'phoneBuzz']} title={t('you.notify.elsewhere')} bindings={kit.bindings} footer={kit.footer} />
      {kit.sheets}
    </SettingsPage>
  );
}
