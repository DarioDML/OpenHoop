import { router } from 'expo-router';
import { Alert, View } from 'react-native';

import type { KeptDatabase } from '@/data/backup/state';
import { useAppData } from '@/data/context';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { Icon, type IconName } from '@/ui/Icon';
import { radius, spacing, useTheme } from '@/ui/theme';

import { dayMonth, sizeText } from './format';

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

export function CopyContentsCards() {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <>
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
    </>
  );
}

export function KeptCard({ kept }: { kept: KeptDatabase }) {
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
