import type { ReactNode } from 'react';

import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { isIos } from '@/lib/platform';
import { AppText } from '@/ui/AppText';
import { Chip } from '@/ui/Chip';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { useConnectionSettings } from '@/ui/settings/sections/ConnectionSettings';
import type { SettingBindings } from '@/ui/settings/SettingRowView';
import { settingById } from '@/ui/settings/settingsIndex';

interface Idea {
  id: string;
  sub: TranslationKey;
  chip?: ReactNode;
}

function IdeaRow({ idea, bindings }: { idea: Idea; bindings: SettingBindings }) {
  const { t } = useT();
  const setting = settingById(idea.id);
  const binding = bindings[idea.id];
  if (setting === undefined) return null;
  return (
    <ListRow
      title={t(setting.label)}
      subtitle={t(idea.sub)}
      chip={idea.chip ?? binding?.status}
      onPress={binding?.kind === 'press' ? binding.onPress : undefined}
      testID={`setting-row-${idea.id}`}
    />
  );
}

export default function NotYetScreen() {
  const { t } = useT();
  const kit = useConnectionSettings();
  const ios = isIos();
  const ideas: readonly Idea[] = [
    ios ? { id: 'healthConnect', sub: 'youPrivacy.notYet.healthConnect' } : { id: 'appleHealth', sub: 'youPrivacy.notYet.appleHealth' },
    { id: 'teams', sub: 'set.teams.sub', chip: <Chip label={t('appSettings.integrations.notBuilt')} tone="pink" small testID="setting-row-teams-chip" /> },
    { id: 'selfHost', sub: 'youPrivacy.notYet.selfHost' },
    { id: 'providerLabs', sub: 'youPrivacy.notYet.partner' },
    { id: 'providerClinician', sub: 'youPrivacy.notYet.partner' },
    { id: 'providerRecords', sub: 'youPrivacy.notYet.partner' },
    { id: 'providerPlugin', sub: 'youPrivacy.notYet.partner' },
  ];
  return (
    <SettingsPage title={t('youPrivacy.connections.notYet')} testID="you-not-yet">
      <AppText variant="body" soft>
        {t('youPrivacy.notYet.intro')}
      </AppText>
      <ListGroup>
        {ideas.map((idea) => (
          <IdeaRow key={idea.id} idea={idea} bindings={kit.bindings} />
        ))}
      </ListGroup>
      <AppText variant="caption" muted testID="not-yet-partner">
        {t('appSettings.provider.partnerBody')} {t('appSettings.provider.consent')}
      </AppText>
      {kit.sheets}
    </SettingsPage>
  );
}
