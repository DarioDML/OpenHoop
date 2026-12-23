import type { ActivityRow, DayRecord } from '@openhoop/core';
import { router } from 'expo-router';
import { useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { formatLongDay } from '@/data/dailyDerived';
import { RECOVERY_CHART_MIN, RECOVERY_GROUP, RECOVERY_SAME_BPM, RECOVERY_TREND_MIN, effortType, recoveryCard, recoveryTrend, type RecoveryCard as CardModel, type RecoveryPoint } from '@/data/trainingTrends';
import { TERMS, basisKey, termFull, termName } from '@/data/terms';
import type { Language } from '@/data/types';
import type { TFunction } from '@/i18n/useT';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { MetricName } from '@/ui/explain/MetricName';
import { Icon, type IconName } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { Sheet } from '@/ui/Sheet';
import { radius, spacing, useTheme } from '@/ui/theme';

import { TrendChart } from './TrendChart';
import { dayMonth, monthName, nounKey } from './trendText';

function bpm(value: number): string {
  return String(Math.round(value));
}

export function RecoveryValues({ peakHr, hrr60, hrr120, testID }: { peakHr: number; hrr60: number; hrr120: number; testID: string }): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const cell = (label: string, drop: number, suffix: string): ReactElement => (
    <View style={{ flex: 1, minWidth: 0, gap: 6 }} testID={`${testID}-${suffix}`}>
      <AppText variant="label" muted>
        {label}
      </AppText>
      <Num size={44} unit={t('unit.bpm')} unitSize={20} unitColor={colors.textMuted}>
        {bpm(drop)}
      </Num>
      <AppText variant="label" muted>
        {t('hrr.fromTo', { from: bpm(peakHr), to: bpm(peakHr - drop) })}
      </AppText>
    </View>
  );
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, paddingVertical: 4 }}>
      {cell(t('hrr.after1'), hrr60, 'after1')}
      {cell(t('hrr.after2'), hrr120, 'after2')}
    </View>
  );
}

export function NeedRow({ icon, title, body, accent }: { icon: IconName; title: string; body: string; accent?: boolean }): ReactElement {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: accent === true ? colors.accentSoft : colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={20} color={accent === true ? colors.accent : colors.textMuted} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <AppText variant="bodyStrong">{title}</AppText>
        <AppText variant="label" muted>
          {body}
        </AppText>
      </View>
    </View>
  );
}

export function RecoveryBullets(): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const items = [
    { title: t('hrr.sheet.hard'), body: t('hrr.sheet.hardBody') },
    { title: t('hrr.sheet.stop'), body: t('hrr.sheet.stopBody') },
    { title: t('hrr.sheet.drop'), body: t('hrr.sheet.dropBody') },
  ];
  return (
    <View>
      {items.map((item, i) => (
        <View
          key={item.title}
          style={[{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start', paddingVertical: spacing.md }, i < items.length - 1 ? { borderBottomWidth: 1, borderBottomColor: colors.border } : null]}>
          <View style={{ width: 8, height: 8, borderRadius: radius.pill, backgroundColor: colors.accent, marginTop: 9 }} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong">{item.title}</AppText>
            <AppText variant="caption" muted>
              {item.body}
            </AppText>
          </View>
        </View>
      ))}
    </View>
  );
}

export function SheetBox({ rows }: { rows: readonly { label: string; value: string; sub: string; testID: string }[] }): ReactElement {
  const { colors } = useTheme();
  return (
    <Card style={{ gap: 0, paddingVertical: 2 }}>
      {rows.map((row, i) => (
        <View key={row.testID} style={[{ gap: 4, paddingVertical: 14 }, i < rows.length - 1 ? { borderBottomWidth: 1, borderBottomColor: colors.border } : null]} testID={row.testID}>
          <AppText variant="label" muted>
            {row.label}
          </AppText>
          <Num size={36}>{row.value}</Num>
          <AppText variant="caption" soft>
            {row.sub}
          </AppText>
        </View>
      ))}
    </Card>
  );
}

function headline(t: TFunction, language: Language, model: CardModel): string {
  const first = model.points[0];
  const latest = model.latest;
  if (first === undefined || latest === null || model.direction === null) return '';
  const sameMonth = first.day.slice(0, 7) === latest.day.slice(0, 7);
  return sameMonth ? t(`hrr.${model.direction}.day`, { date: dayMonth(first.day, language) }) : t(`hrr.${model.direction}.month`, { month: monthName(first.day, language) });
}

function noun(t: TFunction, activities: readonly ActivityRow[], point: RecoveryPoint, days: readonly DayRecord[]): string {
  return t(nounKey(effortType(activities, point.stopT, days)));
}

interface SheetProps {
  model: CardModel;
  day: DayRecord | undefined;
  days: readonly DayRecord[];
  activities: readonly ActivityRow[];
  onClose: () => void;
}

function RecoverySheet({ model, day, days, activities, onClose }: SheetProps): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const basis = basisKey(TERMS.hrRecovery, day);
  const latest = model.latest;
  const rows = [
    latest === null
      ? { label: t('hrr.sheet.latest'), value: t('hrr.none'), sub: t('hrr.sheet.noneLatest'), testID: 'hrr-sheet-latest' }
      : {
          label: t('hrr.sheet.latest'),
          value: t('hrr.bpm', { value: bpm(latest.hrr60) }),
          sub: t('hrr.sheet.latestSub', { noun: noun(t, activities, latest, days), date: formatLongDay(latest.day, language), hrr120: bpm(latest.hrr120) }),
          testID: 'hrr-sheet-latest',
        },
    model.count >= RECOVERY_CHART_MIN && model.average60 !== null
      ? { label: t('hrr.sheet.average'), value: t('hrr.bpm', { value: bpm(model.average60) }), sub: t('hrr.sheet.averageSub', { count: model.count }), testID: 'hrr-sheet-average' }
      : {
          label: t('hrr.sheet.average'),
          value: t('hrr.sheet.averageLater', { min: RECOVERY_CHART_MIN }),
          sub: latest === null ? t('hrr.sheet.noneAverageSub') : t('hrr.sheet.averageLaterSub', { count: model.count }),
          testID: 'hrr-sheet-average',
        },
  ];
  return (
    <Sheet visible onClose={onClose} title={t(TERMS.hrRecovery.name)} subtitle={t(termFull('hrRecovery'))} testID="hrr-sheet">
      <AppText variant="body" soft>
        {t('hrr.sheet.body')}
      </AppText>
      <SheetBox rows={rows} />
      <RecoveryBullets />
      {basis === null ? null : (
        <AppText variant="caption" muted style={{ paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border }} testID="hrr-sheet-basis">
          {t('explain.basedOn', { sources: t(basis) })}
        </AppText>
      )}
    </Sheet>
  );
}

function Progress({ count }: { count: number }): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const label = t('hrr.progress', { count, min: RECOVERY_TREND_MIN });
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      testID="hrr-progress"
      style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
      {Array.from({ length: RECOVERY_TREND_MIN }, (_, i) => (
        <View
          key={i}
          style={{ width: 14, height: 14, borderRadius: radius.pill, backgroundColor: i < count ? colors.accent : 'transparent', borderWidth: i < count ? 0 : 1.5, borderColor: colors.textMuted }}
        />
      ))}
      <AppText variant="label" muted style={{ marginLeft: 6 }}>
        {label}
      </AppText>
    </View>
  );
}

interface Props {
  days: readonly DayRecord[];
  index: number;
  activities: readonly ActivityRow[];
}

export function RecoveryCard({ days, index, activities }: Props): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const model = recoveryCard(days, index);
  const target = { term: 'hrRecovery' as const, index, shown: null };
  const latest = model.latest;
  const first = model.points[0];
  const middle = model.points[Math.floor((model.points.length - 1) / 2)];
  return (
    <Card testID="card-hr-recovery" style={{ gap: spacing.md }}>
      <MetricName target={target} variant="cardTitle" accessibilityLabel={t('hrr.about')} onPress={() => setOpen(true)} testID="hrr-name" />
      {model.state === 'trend' && latest !== null ? (
        <View style={{ gap: spacing.sm, marginTop: -4 }}>
          <AppText variant="title" testID="hrr-headline">
            {headline(t, language, model)}
          </AppText>
          <AppText variant="label" soft>
            {t('hrr.trendSub', { from: bpm(model.from ?? 0), to: bpm(model.to ?? 0), group: RECOVERY_GROUP, count: model.count, same: RECOVERY_SAME_BPM })}
          </AppText>
        </View>
      ) : null}
      {model.state === 'first' && latest !== null ? (
        <View style={{ gap: spacing.sm, marginTop: -4 }}>
          <AppText variant="title" testID="hrr-headline">
            {t(model.count === 1 ? 'hrr.first' : 'hrr.latest')}
          </AppText>
          <AppText variant="label" soft>
            {model.needed === 1
              ? t('hrr.firstSubOne', { noun: noun(t, activities, latest, days), date: formatLongDay(latest.day, language), min: RECOVERY_TREND_MIN })
              : t('hrr.firstSub', { noun: noun(t, activities, latest, days), date: formatLongDay(latest.day, language), min: RECOVERY_TREND_MIN, needed: model.needed })}
          </AppText>
        </View>
      ) : null}
      {latest !== null ? <RecoveryValues peakHr={latest.peakHr} hrr60={latest.hrr60} hrr120={latest.hrr120} testID="hrr" /> : null}
      {model.count >= RECOVERY_CHART_MIN && first !== undefined && middle !== undefined && latest !== null ? (
        <>
          <TrendChart
            testID="hrr-chart"
            height={120}
            dots="all"
            accessibilityLabel={t('hrr.chartLabel', { count: model.count, from: bpm(first.hrr60), to: bpm(latest.hrr60) })}
            labels={[dayMonth(first.day, language), dayMonth(middle.day, language), dayMonth(latest.day, language)]}
            series={[{ data: model.points.map((p) => p.hrr60), color: colors.accent }]}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <View style={{ width: 18, height: 3, borderRadius: 2, backgroundColor: colors.accent }} />
            <AppText variant="label" soft style={{ flexShrink: 1 }}>
              {t('hrr.legend')}
            </AppText>
          </View>
        </>
      ) : null}
      {model.state === 'first' ? <Progress count={model.count} /> : null}
      {model.state === 'none' ? (
        <>
          <View style={{ gap: spacing.sm, marginTop: -4 }}>
            <AppText variant="title" testID="hrr-headline">
              {t('hrr.none')}
            </AppText>
            <AppText variant="label" soft>
              {t('hrr.noneBody')}
            </AppText>
          </View>
          <View style={{ gap: spacing.lg, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border }}>
            <NeedRow icon="pulse" title={t('hrr.need.hard')} body={t('hrr.need.hardBody')} accent />
            <NeedRow icon="pause" title={t('hrr.need.stop')} body={t('hrr.need.stopBody')} />
            <NeedRow icon="calendar" title={t('hrr.need.next')} body={t('hrr.need.nextBody')} />
          </View>
        </>
      ) : null}
      {open ? <RecoverySheet model={model} day={days[index]} days={days} activities={activities} onClose={() => setOpen(false)} /> : null}
    </Card>
  );
}

export function RecoverySummaryCard({ days, index, activities }: Props): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const latest = recoveryCard(days, index).latest;
  const title = latest === null ? termName('hrRecovery', t) : t('training.recovery.after', { noun: noun(t, activities, latest, days) });
  return (
    <Pressable
      testID="hrr-summary"
      accessibilityRole="link"
      accessibilityLabel={title}
      onPress={() => router.push('/training/recovery')}
      style={({ pressed }) => ({ gap: spacing.md, padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surface, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
        <AppText variant="cardTitle" style={{ flexShrink: 1 }} testID="hrr-summary-title">
          {title}
        </AppText>
        <Icon name="chevronRight" color={colors.textMuted} size={18} />
      </View>
      {latest === null ? (
        <AppText variant="label" muted testID="hrr-summary-none">
          {t('training.recovery.none')}
        </AppText>
      ) : (
        <RecoveryValues peakHr={latest.peakHr} hrr60={latest.hrr60} hrr120={latest.hrr120} testID="hrr-summary" />
      )}
    </Pressable>
  );
}

export function RecoveryHistory({ days, index, activities }: Props): ReactElement {
  const { t, language } = useT();
  const points = recoveryTrend(days.slice(0, index + 1)).reverse();
  if (points.length === 0) {
    return (
      <Card testID="hrr-history">
        <AppText variant="label" muted testID="hrr-history-none">
          {t('training.recovery.historyNone')}
        </AppText>
      </Card>
    );
  }
  return (
    <View testID="hrr-history">
      <ListGroup>
        {points.map((point) => (
        <ListRow
          key={`${point.day}:${point.stopT}`}
          title={formatLongDay(point.day, language)}
          subtitle={`${t('training.recovery.row', { noun: noun(t, activities, point, days), peak: bpm(point.peakHr) })}
${t('training.recovery.rowValues', { hrr60: bpm(point.hrr60), hrr120: bpm(point.hrr120) })}`}
          href={{ pathname: '/training', params: { day: point.day, range: 'day' } }}
          testID={`hrr-history-${point.day}`}
        />
        ))}
      </ListGroup>
    </View>
  );
}
