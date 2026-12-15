import { useT } from '@/i18n/useT';
import { isIos } from '@/lib/platform';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { useConnectionSettings } from '@/ui/settings/sections/ConnectionSettings';
import { SettingsGroup } from '@/ui/settings/SettingRowView';

export default function ConnectionsScreen() {
  const { t } = useT();
  const kit = useConnectionSettings();
  const store = isIos() ? 'appleHealth' : 'healthConnect';
  return (
    <SettingsPage title={t('set.section.connections')} testID="you-connections">
      <SettingsGroup ids={[store, 'smartScale', 'strava']} bindings={kit.bindings} testID="settings-section-connections" />
      <ListGroup>
        <ListRow title={t('youPrivacy.connections.notYet')} subtitle={t('youPrivacy.connections.notYetSub')} href="/you/not-yet" testID="connections-not-yet" />
      </ListGroup>
      {kit.footer}
    </SettingsPage>
  );
}
