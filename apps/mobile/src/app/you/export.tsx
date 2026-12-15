import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { ExportRows } from '@/ui/backup/ExportRows';
import { lastCopyText } from '@/ui/backup/format';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { tile } from '@/ui/manage/tiles';
import { useTheme } from '@/ui/theme';

export default function ExportScreen() {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { backup } = useAppData();

  return (
    <SettingsPage title={t('youBackup.out.title')} tint="neutral" notice testID="export-page">
      <ExportRows />

      <ListGroup>
        <ListRow icon={tile(colors, 'lock', 'plain')} title={t('copy.title')} subtitle={lastCopyText(backup.lastCopy, t, language)} href="/you/backup" testID="data-copy" />
      </ListGroup>
      <AppText variant="label" muted>
        {t('copy.other.note')}
      </AppText>
    </SettingsPage>
  );
}
