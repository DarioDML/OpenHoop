import { router } from 'expo-router';
import { Alert, View } from 'react-native';

import { copyAgeDays, daysOnlyHere } from '@/data/backup/view';
import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { CopyStrip } from '@/ui/backup/CopyStrip';
import type { KeptDatabase } from '@/data/backup/state';
import { copyHeadline, dayMonth, localDayOf, sizeText } from '@/ui/backup/format';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { Icon, type IconName } from '@/ui/Icon';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { ToggleRow } from '@/ui/manage/rows';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { tile } from '@/ui/manage/tiles';
import { radius, spacing, useTheme } from '@/ui/theme';
import type { TranslationKey } from '@/i18n';

const IN_IT: readonly TranslationKey[] = ['copy.in.days', 'copy.in.logs', 'copy.in.strength', 'copy.in.choices'];
const NOT_IN_IT: readonly TranslationKey[] = ['copy.out.keys', 'copy.out.band', 'copy.out.sessions'];

function Item({ icon, text, positive }: { icon: IconName; text: string; positive: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md }}>
      <View style={{ width: 24, height: 24, borderRadius: radius.pill, backgroundColor: positive ? colors.positiveSoft : colors.surface3, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={14} strokeWidth={2.5} color={positive ? colors.positive : colors.textSoft} />
      </View>
      <AppText variant="body" soft style={{ flex: 1, minWidth: 0 }}>
        {text}
      </AppText>
    </View>
  );
}

function KeptCard({ kept }: { kept: KeptDatabase }) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { backupActions } = useAppData();
  const confirmDelete = (): void => {
    Alert.alert(t('copy.kept.deleteTitle'), t('copy.kept.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: () => void backupActions.deleteKept(kept.name) },
    ]);
  };
  return (
    <Card tone="warning" style={{ gap: spacing.sm }} testID={`copy-kept-${kept.name}`}>
      <AppText variant="bodyStrong" color={colors.warning}>
        {t('copy.kept.title')}
      </AppText>
      <AppText variant="label" muted numeric>
        {t('copy.kept.meta', { date: dayMonth(kept.day, language), size: sizeText(kept.bytes, language) })}
      </AppText>
      <AppText variant="body">{t('copy.kept.body')}</AppText>
      <Button
        label={t('copy.kept.try')}
        variant="secondary"
        compact
        onPress={() => {
          void backupActions.tryKept(kept.name);
          router.push('/you/copy/restore');
        }}
        testID={`copy-kept-try-${kept.name}`}
        style={{ alignSelf: 'flex-start' }}
      />
      <Button label={t('copy.kept.delete')} variant="tertiary" compact onPress={confirmDelete} testID={`copy-kept-delete-${kept.name}`} style={{ alignSelf: 'flex-start' }} />
    </Card>
  );
}

export default function CopyScreen() {
  const { t } = useT();
  const { colors } = useTheme();
  const { backup, backupActions, days, storageProblem } = useAppData();
  const nowS = Math.floor(Date.now() / 1000);
  const last = backup.lastCopy;
  const headline = copyHeadline(copyAgeDays(last?.madeAt ?? null, nowS));
  const dayList = days.map((record) => record.day).sort();
  const onlyHere = daysOnlyHere(dayList, last?.lastDay ?? null);
  const canMake = storageProblem === null;

  return (
    <SettingsPage title={t('copy.title')} testID="copy-page">
      <View style={{ gap: spacing.md }}>
        <AppText variant="h2" accessibilityRole="header" testID="copy-age">
          {t(headline.key, headline.count === undefined ? undefined : { count: headline.count })}
        </AppText>
        <AppText variant="lead" soft>
          {t('copy.lead')}
        </AppText>
        <CopyStrip firstDay={dayList[0] ?? null} copy={last === null ? null : { madeDay: localDayOf(last.madeAt), days: last.days }} onlyHere={onlyHere} />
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

      <Card style={{ gap: spacing.md }} testID="copy-in">
        <AppText variant="cardTitle">{t('copy.in.title')}</AppText>
        {IN_IT.map((key) => (
          <Item key={key} icon="check" positive text={t(key)} />
        ))}
      </Card>
      <Card style={{ gap: spacing.md }} testID="copy-out">
        <AppText variant="cardTitle">{t('copy.out.title')}</AppText>
        {NOT_IN_IT.map((key) => (
          <Item key={key} icon="close" positive={false} text={t(key)} />
        ))}
      </Card>
      <Card style={{ flexDirection: 'row', gap: spacing.md }} testID="copy-lock">
        <Icon name="lock" size={22} color={colors.warning} />
        <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
          <AppText variant="bodyStrong">{t('copy.lock.title')}</AppText>
          <AppText variant="body" soft>
            {t('copy.lock.body')}
          </AppText>
        </View>
      </Card>

      <CapHeader title={t('copy.have.title')} />
      <ListGroup>
        <ListRow icon={tile(colors, 'download', 'plain')} title={t('copy.restore')} subtitle={t('copy.restoreBody')} href="/you/copy/restore" testID="copy-restore" />
        <ListRow icon={tile(colors, 'check', 'plain')} title={t('copy.check')} subtitle={t('copy.checkBody')} href={{ pathname: '/you/copy/restore', params: { mode: 'check' } }} testID="copy-check" />
      </ListGroup>
      {canMake ? (
        <ListGroup>
          <ToggleRow title={t('copy.remind')} subtitle={t('copy.remindBody')} value={backup.reminder !== false} onChange={(on) => void backupActions.setReminder(on)} testID="copy-remind" />
        </ListGroup>
      ) : null}

      <CapHeader title={t('copy.other.title')} />
      <ListGroup>
        <ListRow icon={tile(colors, 'upload', 'plain')} title={t('set.importExport')} subtitle={t('set.importExport.sub')} href="/you/data" testID="copy-other" />
      </ListGroup>
      <AppText variant="label" muted>
        {t('copy.other.note')}
      </AppText>
    </SettingsPage>
  );
}
