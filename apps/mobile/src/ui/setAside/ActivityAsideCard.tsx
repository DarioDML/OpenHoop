import { spanProblem } from '@openhoop/analytics';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import type { ActivityEntry } from '@/data/activities';
import { useT } from '@/i18n/useT';
import { formatDuration } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { MetricName } from '@/ui/explain/MetricName';
import { Num } from '@/ui/Num';
import { spacing, useTheme } from '@/ui/theme';

const RING = 120;

export function AsideLoadRing(): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <View
      testID="detail-aside-ring"
      accessible
      accessibilityRole="image"
      accessibilityLabel={t('setAside.activity.ring')}
      style={{ width: RING, height: RING, borderRadius: RING / 2, borderWidth: 8, borderColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
      <Num size={40} color={colors.textMuted} maxFontSizeMultiplier={1}>
        –
      </Num>
      <AppText variant="caption" muted maxFontSizeMultiplier={1.2}>
        {t('activity.live.load')}
      </AppText>
    </View>
  );
}

export function ActivityAsideCard({ entry, index, onFix }: { entry: ActivityEntry; index: number; onFix: () => void }): ReactElement {
  const { t } = useT();
  const long = spanProblem(entry.start, entry.end) === 'too-long';
  return (
    <Card tone="outline" testID="detail-aside" style={{ gap: spacing.md }}>
      <MetricName target={{ term: 'setAside', index, shown: null }} variant="cardTitle" testID="detail-aside-name" />
      <AppText variant="body" soft testID="detail-aside-why">
        {long ? t('setAside.activity.long', { duration: formatDuration(t, entry.end - entry.start) }) : t('setAside.activity.endsFirst')}
      </AppText>
      <AppText variant="body" muted>
        {t('setAside.activity.kept')}
      </AppText>
      <Button label={t('setAside.fixEnd')} icon="edit" variant="secondary" onPress={onFix} testID="detail-aside-fix" />
      <Pressable accessibilityRole="link" onPress={() => router.push('/you/set-aside')} testID="detail-aside-all" style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText variant="link">{t('setAside.all')}</AppText>
      </Pressable>
    </Card>
  );
}
