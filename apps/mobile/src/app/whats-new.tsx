import Constants from 'expo-constants';

import { useT } from '@/i18n/useT';
import { parseNotes } from '@/lib/updates/notesBlocks';
import { notesFor } from '@/lib/updates/whatsNew';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { ReleaseNotes } from '@/ui/update/ReleaseNotes';

export default function WhatsNewScreen() {
  const { t } = useT();
  const version = Constants.expoConfig?.version ?? '0';
  const notes = notesFor(version);
  return (
    <SettingsPage title={t('update.whatsNewTitle', { version })} testID="whats-new-screen">
      <Card>{notes === null ? <AppText variant="body">{t('update.installed', { version })}</AppText> : <ReleaseNotes blocks={parseNotes(notes)} />}</Card>
    </SettingsPage>
  );
}
