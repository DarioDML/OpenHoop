import { View } from 'react-native';

import { daysOnlyHere } from '@/data/backup/view';
import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { CopyContentsCards } from '@/ui/backup/CopyCards';
import { CopyStrip } from '@/ui/backup/CopyStrip';
import { localDayOf } from '@/ui/backup/format';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { spacing } from '@/ui/theme';

export default function CopyContentsScreen() {
  const { t } = useT();
  const { backup, days } = useAppData();
  const last = backup.lastCopy;
  const dayList = days.map((record) => record.day).sort();
  const onlyHere = daysOnlyHere(dayList, last?.lastDay ?? null);

  return (
    <SettingsPage title={t('youBackup.contents')} testID="copy-contents-page">
      <View style={{ gap: spacing.md }}>
        <AppText variant="lead" soft>
          {t('copy.lead')}
        </AppText>
        <CopyStrip firstDay={dayList[0] ?? null} copy={last === null ? null : { madeDay: localDayOf(last.madeAt), days: last.days }} onlyHere={onlyHere} />
      </View>
      <CopyContentsCards />
    </SettingsPage>
  );
}
