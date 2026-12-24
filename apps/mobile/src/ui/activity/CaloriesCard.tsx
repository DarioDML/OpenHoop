import { router, type Href } from 'expo-router';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { caloriesForDay } from '@/data/energyDerived';
import { termName } from '@/data/terms';
import { useWeightKg } from '@/data/useWeight';
import { useT } from '@/i18n/useT';
import { formatDuration, formatNumber } from '@/lib/format';
import { StatRow, StatTile } from '@/ui/activity/parts';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { Icon } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { radius, spacing, useTheme } from '@/ui/theme';
import type { DayRecord } from '@openhoop/core';

export function CaloriesTile({ day, href, index }: { day: DayRecord; href: Href; index: number }) {
  const { detail } = useExplain();
  const { userData, profile } = useAppData();
  const weightKg = useWeightKg();
  const { t, language, reason } = useT();
  const { colors } = useTheme();
  const view = caloriesForDay(day, userData, weightKg, profile);
  const fmt = (v: number): string => formatNumber(v, 0, language);
  const estimate = view.estimate;
  return (
    <Pressable
      testID="calories-tile"
      accessibilityRole="button"
      accessibilityLabel={estimate === null ? termName('calories', t) : `${termName('calories', t)}, ${fmt(estimate.totalKcal)} ${t('calories.unit')}, ${t('calories.estimate')}`}
      onPress={() => detail({ term: 'calories', index, shown: { value: estimate === null ? null : fmt(estimate.totalKcal), unit: t('calories.unit'), reason: view.reason }, href })}
      style={({ pressed }) => ({ flex: 1, gap: 10, padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surface, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        <AppText variant="name">
          {termName('calories', t)}
        </AppText>
        <Icon name="chevronRight" color={colors.textMuted} size={12} />
      </View>
      {estimate === null ? (
        <AppText variant="bodyStrong" muted testID="calories-reason">
          {reason(view.reason)}
        </AppText>
      ) : (
        <Num size={44} unit={t('calories.unit')} unitSize={16} unitColor={colors.textMuted} adjustsFontSizeToFit testID="calories-total" accessibilityLabel={`${fmt(estimate.totalKcal)} ${t('calories.unit')}`}>
          {fmt(estimate.totalKcal)}
        </Num>
      )}
      {estimate === null ? null : (
        <AppText variant="caption" muted testID="calories-estimate">
          {t('calories.estimate')}
        </AppText>
      )}
      <AppText variant="caption" muted testID="calories-split">
        {estimate === null ? t('loadScreen.calories.caption') : t('training.calories.split', { resting: fmt(estimate.restingKcal), active: fmt(estimate.activeKcal) })}
      </AppText>
    </Pressable>
  );
}

export function CaloriesCard({ day, compact = false }: { day: DayRecord; compact?: boolean }) {
  const { userData, profile } = useAppData();
  const weightKg = useWeightKg();
  const { t, language, reason } = useT();
  const view = caloriesForDay(day, userData, weightKg, profile);
  const fmt = (v: number): string => formatNumber(v, 0, language);
  const estimate = view.estimate;

  return (
    <Card testID="calories-card" style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
        <AppText variant="cardTitle">{t('calories.title')}</AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          {compact && estimate !== null ? <Chip label={t('calories.estimate')} tone="info" /> : null}
        </View>
      </View>
      {estimate === null ? (
        <>
          {compact ? null : (
            <AppText variant="bodyStrong" muted testID="calories-reason">
              {reason(view.reason)}
            </AppText>
          )}
          {view.reason === 'no-profile' ? (
            <>
              <AppText variant="label" muted>
                {t('calories.needsProfile')}
              </AppText>
              <Button label={t('calories.completeProfile')} variant="secondary" onPress={() => router.push('/you/edit')} testID="calories-profile" />
            </>
          ) : null}
        </>
      ) : (
        <>
          {compact ? null : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Num size={40} unit={t('calories.unit')} testID="calories-total">
                {fmt(estimate.totalKcal)}
              </Num>
              <Chip label={t('calories.estimate')} tone="info" />
            </View>
          )}
          <StatRow>
            <StatTile label={t('calories.resting')} value={fmt(estimate.restingKcal)} unit={t('calories.unit')} testID="calories-resting" />
            <StatTile label={t('calories.active')} value={fmt(estimate.activeKcal)} unit={t('calories.unit')} testID="calories-active" />
            <StatTile label={t('calories.activeTime')} value={formatDuration(t, estimate.activeMinutes * 60)} testID="calories-active-time" />
          </StatRow>
          {view.coverage !== null && view.coverage < 1 ? (
            <AppText variant="label" muted testID="calories-coverage">
              {t('calories.coverage', { percent: Math.round(view.coverage * 100) })}
            </AppText>
          ) : null}
          {userData.sex === 'other' ? (
            <AppText variant="label" muted testID="calories-other">
              {t('calories.other')}
            </AppText>
          ) : null}
        </>
      )}
      <AppText variant="caption" muted>
        {t('calories.method', { threshold: view.thresholdBpm === null ? '–' : fmt(view.thresholdBpm) })}
      </AppText>
    </Card>
  );
}
