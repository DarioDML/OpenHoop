import { router } from 'expo-router';
import { View } from 'react-native';

import { copyAgeDays } from '@/data/backup/view';
import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { KeptCard } from '@/ui/backup/CopyCards';
import { useExportActions } from '@/ui/backup/ExportRows';
import { copyHeadline } from '@/ui/backup/format';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { ToggleRow } from '@/ui/manage/rows';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { usePrivacySettings } from '@/ui/settings/sections/PrivacySettings';
import { SettingsGroup, type SettingBindings } from '@/ui/settings/SettingRowView';
import { StorageTiles } from '@/ui/settings/StorageTiles';
import { spacing, useTheme } from '@/ui/theme';

export default function BackupScreen() {
  const { t } = useT();
  const { colors } = useTheme();
  const { backup, backupActions, storageProblem, userData, updateUserData } = useAppData();
  const privacy = usePrivacySettings();
  const exports = useExportActions();
  const nowS = Math.floor(Date.now() / 1000);
  const last = backup.lastCopy;
  const headline = copyHeadline(copyAgeDays(last?.madeAt ?? null, nowS));
  const canMake = storageProblem === null;
  const use = userData.vendorUse;
  const retention = privacy.bindings.retention;
  const space: SettingBindings = retention === undefined ? {} : { retention: { ...retention, sub: t('youBackup.space.body'), extra: <StorageTiles /> } };
  const busy = exports.exporting !== null;

  return (
    <SettingsPage title={t('set.section.backup')} testID="copy-page">
      <View style={{ gap: spacing.md }}>
        <AppText variant="h2" accessibilityRole="header" testID="copy-age">
          {t(headline.key, headline.count === undefined ? undefined : { count: headline.count })}
        </AppText>
        <AppText variant="lead" soft testID="backup-lead">
          {t('youBackup.lead')}
        </AppText>
        {canMake ? <Button label={t(last === null ? 'copy.makeFirst' : 'copy.make')} onPress={() => router.push('/you/copy/new')} testID="copy-make" /> : null}
      </View>

      {backup.restoreUndone ? (
        <Card tone="warning" style={{ gap: spacing.sm }} testID="copy-undone">
          <AppText variant="bodyStrong" color={colors.warning}>
            {t('copy.undone.title')}
          </AppText>
          <AppText variant="body">{t('copy.undone.body')}</AppText>
          <Button label={t('copy.undone.action')} variant="secondary" compact onPress={() => void backupActions.acceptRestoreUndone()} testID="copy-undone-accept" style={{ alignSelf: 'flex-start' }} />
        </Card>
      ) : null}

      {backup.kept.map((kept) => (
        <KeptCard key={kept.name} kept={kept} />
      ))}

      <ListGroup>
        <ListRow title={t('copy.restore')} subtitle={t('youBackup.restoreBody')} href="/you/copy/restore" testID="copy-restore" />
        <ListRow title={t('copy.check')} subtitle={t('youBackup.checkBody')} href={{ pathname: '/you/copy/restore', params: { mode: 'check' } }} testID="copy-check" />
        <ListRow title={t('youBackup.contents')} subtitle={t('youBackup.contentsBody')} href="/you/copy/contents" testID="copy-contents" />
        {canMake ? <ToggleRow title={t('copy.remind')} subtitle={t('copy.remindBody')} value={backup.reminder !== false} onChange={(on) => void backupActions.setReminder(on)} testID="copy-remind" /> : null}
      </ListGroup>

      <CapHeader title={t('youBackup.in.title')} />
      <ListGroup>
        <ListRow title={t('set.importFiles')} subtitle={t('youBackup.in.importBody')} href="/you/data" testID="backup-import" />
        <ToggleRow
          title={t('youBackup.in.history')}
          subtitle={t('youBackup.in.historyBody')}
          value={use.history}
          onChange={(history) => void updateUserData({ vendorUse: { ...use, history } })}
          testID="backup-use-history"
        />
        <ToggleRow
          title={t('youBackup.in.accuracy')}
          subtitle={t('youBackup.in.accuracyBody')}
          value={use.accuracy}
          onChange={(accuracy) => void updateUserData({ vendorUse: { ...use, accuracy } })}
          testID="backup-use-accuracy"
        />
      </ListGroup>

      <CapHeader title={t('youBackup.out.title')} />
      <ListGroup>
        <ListRow title={t('settings.export')} subtitle={t('youBackup.out.exportBody')} href="/you/export" testID="backup-export" />
        <ListRow
          title={t('youBackup.out.settings')}
          subtitle={exports.exporting === 'settings' ? t('privacy.export.busy') : t('youBackup.out.settingsBody')}
          onPress={() => void exports.run('settings')}
          disabled={busy}
          testID="backup-export-settings"
        />
        <ListRow
          title={t('youBackup.out.days')}
          subtitle={exports.exporting === 'days' ? t('privacy.export.busy') : t('youBackup.out.daysBody')}
          onPress={exports.askDays}
          disabled={busy}
          testID="backup-export-days"
        />
        <ListRow title={t('aboutx.donateData.row')} subtitle={t('youBackup.out.donateBody')} href="/settings/donate-data" testID="data-donate" />
      </ListGroup>
      {exports.daysSheet}

      <SettingsGroup ids={['retention']} bindings={space} title={t('youBackup.space.title')} testID="backup-space" />
    </SettingsPage>
  );
}
