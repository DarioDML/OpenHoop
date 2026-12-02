import type { DayRecord, Derived } from '@openhoop/core';
import { router } from 'expo-router';
import { useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { sliceEndingAt } from '@/data/dailyDerived';
import { baselineAt, shownLoad, visibleReadiness, type Baseline, type MetricKey } from '@/data/derived';
import { usualStatus } from '@/data/usual';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { buildingProgress, remaining } from '@/data/progress';
import { aimAt } from '@/data/loadDerived';
import { isOwnRange, readinessVerdict, type ContributorId } from '@/data/readinessDerived';
import { TERMS, termName, type TermId } from '@/data/terms';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatNumber, formatSigned } from '@/lib/format';
import { formatTemperatureDelta, useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { SectionTitle } from '@/ui/daily/bits';
import type { MetricSlug } from '@/ui/daily/metrics';
import { pastDayOf, withDay, type DayRoute } from '@/ui/daily/useDayParam';
import { useUsual, type UsualView } from '@/ui/daily/useUsual';
import { useExplain, type ExplainTarget } from '@/ui/explain/ExplainProvider';
import { FlagNotice } from '@/ui/FlagNotice';
import { Icon } from '@/ui/Icon';
import { LevelNote } from '@/ui/LevelNote';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { MissingValue } from '@/ui/MetricTile';
import { PARITY } from '@/ui/parity';
import { MetricRow } from '@/ui/MetricRow';
import { weekdayShort } from '@/ui/readiness/format';
import { HrvTrendCard } from '@/ui/readiness/HrvTrendCard';
import { LoadTargetCard } from '@/ui/readiness/LoadTargetCard';
import { UnusualNightCard } from '@/ui/readiness/UnusualNightCard';
import { RingTickLine, ScoreRing, type BuildingRing } from '@/ui/ScoreRing';
import { Sheet } from '@/ui/Sheet';
import { SignedBar } from '@/ui/SignedBar';
import { radius, readinessBand, readinessColor, spacing, useTheme } from '@/ui/theme';
import { ValueBars } from '@/ui/ValueBars';

interface ContributorSpec {
  id: ContributorId;
  term: TermId;
  key: MetricKey;
  decimals: number;
  unit: TranslationKey | null;
  href: DayRoute;
  slug: MetricSlug | null;
  pick: (day: DayRecord) => Derived;
}

const CONTRIBUTORS: readonly ContributorSpec[] = [
  { id: 'hrv', term: 'hrv', key: 'hrv', decimals: 0, unit: 'unit.ms', href: '/health/vital/hrv', slug: 'hrv', pick: (d) => d.hrv },
  { id: 'rhr', term: 'restingHr', key: 'restingHr', decimals: 0, unit: 'unit.bpm', href: '/health/vital/resting-heart-rate', slug: 'rhr', pick: (d) => d.restingHr },
  { id: 'sleep', term: 'sleepScore', key: 'sleepScore', decimals: 0, unit: 'unit.percent', href: '/sleep', slug: null, pick: (d) => d.sleep.score },
  { id: 'resp', term: 'respiratoryRate', key: 'respiratoryRate', decimals: 1, unit: 'unit.perMin', href: '/health/vital/respiratory-rate', slug: 'resp', pick: (d) => d.respiratoryRate },
  { id: 'spo2', term: 'spo2', key: 'spo2', decimals: 1, unit: 'unit.percent', href: '/health/vital/blood-oxygen', slug: 'spo2', pick: (d) => d.spo2 },
];

export function readinessTarget(day: DayRecord, index: number, language: 'en' | 'nl'): ExplainTarget {
  const visible = visibleReadiness(day);
  return { term: 'readiness', index, shown: { value: visible.value === null ? null : formatNumber(visible.value, 0, language), unit: null, reason: visible.reason } };
}

export function ReadinessDayHero({ days, index }: { days: readonly DayRecord[]; index: number }): ReactElement | null {
  const { t, language } = useT();
  const { colors } = useTheme();
  const explain = useExplain();
  const day = days[index];
  if (day === undefined) return null;
  const visible = visibleReadiness(day);
  const value = visible.value;
  const progress = buildingProgress('readiness', days, index);
  const building: BuildingRing | null = progress === null ? null : { left: remaining(progress), have: progress.have, need: progress.need };
  const band = readinessBand(value);
  const verdict = building === null ? readinessVerdict(value, day.readinessContributions, isOwnRange(day)) : null;
  const previous = index > 0 ? days[index - 1] : undefined;
  const yesterday = previous === undefined ? null : visibleReadiness(previous).value;
  const target = readinessTarget(day, index, language);
  const verdictText =
    verdict === null
      ? null
      : verdict.band === 'high'
        ? t('readinessScreen.verdict.high')
        : `${verdict.driver === null ? t(`readinessScreen.verdict.plain.${verdict.band}`) : t(`readinessScreen.verdict.driver.${verdict.driver}`)} ${t(`readinessScreen.verdict.advice.${verdict.band}`)}`;
  const tone = readinessColor(colors, value);
  return (
    <View style={{ alignItems: 'center', gap: 10 }}>
      <ScoreRing
        testID="ring-readiness-detail"
        label={termName('readiness', t)}
        value={value}
        max={100}
        reason={visible.reason}
        building={building}
        onExplain={() => explain.detail(target)}
        color={tone}
        size={200}
        strokeWidth={10}
        scale={t('ring.ofMax', { max: 100 })}
        tickValue={yesterday}
        numberSize={88}
        showLabel={false}
      />
      {band === null || day.readinessCalibrating ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('made.open', { name: `${termName('readiness', t)}, ${t(`readiness.${band}`)}` })}
          onPress={() => explain.detail(target)}
          testID="readiness-band"
          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <AppText variant="sheetHeading" color={tone}>
            {t(`readiness.${band}`)}
          </AppText>
          <Icon name="chevronRight" size={16} color={colors.textMuted} />
        </Pressable>
      )}
      {value === null || !isOwnRange(day) ? null : (
        <AppText variant="cardTitle" testID="readiness-usual">
          {t('ring.usualReadiness')}
        </AppText>
      )}
      <RingTickLine value={yesterday} past={index !== days.length - 1} testID="readiness-tick" />
      {value === null ? null : <ReadinessScale value={value} />}
      {verdictText === null ? null : (
        <AppText variant="body" soft style={{ textAlign: 'center', maxWidth: 340 }} testID="readiness-verdict">
          {verdictText}
        </AppText>
      )}
    </View>
  );
}

const SCALE_BANDS = [
  { key: 'low', from: 0, to: 34 },
  { key: 'medium', from: 34, to: 67 },
  { key: 'high', from: 67, to: 100 },
] as const;

/** The readiness scale from 0 to 100 with its three bands, a usual night at 50 and this value's dot. */
function ReadinessScale({ value }: { value: number }): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const shown = Math.round(value);
  const at = `${Math.min(100, Math.max(0, shown))}%` as const;
  const bandColor = (key: 'low' | 'medium' | 'high'): string => (key === 'low' ? colors.metric.readinessLow : key === 'medium' ? colors.metric.readinessMid : colors.metric.readinessHigh);
  return (
    <View style={{ alignSelf: 'stretch', gap: 6, paddingTop: spacing.sm }} testID="readiness-scale">
      <View accessible accessibilityRole="image" accessibilityLabel={t('readinessScreen.scaleA11y', { value: formatNumber(shown, 0, language) })} style={{ height: 20, justifyContent: 'center', marginHorizontal: 10 }}>
        <View style={{ flexDirection: 'row', gap: 2, height: 14 }}>
          {SCALE_BANDS.map((band) => (
            <View key={band.key} style={{ flex: band.to - band.from, borderRadius: radius.pill, backgroundColor: bandColor(band.key) }} />
          ))}
        </View>
        <View style={{ position: 'absolute', left: '50%', top: 1, width: 2, height: 18, marginLeft: -1, backgroundColor: colors.background }} />
        <View
          style={{ position: 'absolute', left: at, top: 0, width: 20, height: 20, marginLeft: -10, borderRadius: radius.pill, backgroundColor: colors.text, borderWidth: 3, borderColor: colors.sheet }}
          testID="readiness-scale-dot"
        />
      </View>
      <View style={{ height: 20, marginHorizontal: 10 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {[0, 34, 67, 100].map((tick) => (
          <AppText key={tick} variant="label" soft numeric style={{ position: 'absolute', left: `${tick}%`, width: 40, marginLeft: tick === 0 ? 0 : tick === 100 ? -40 : -20, textAlign: tick === 0 ? 'left' : tick === 100 ? 'right' : 'center' }}>
            {String(tick)}
          </AppText>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: spacing.lg, rowGap: 6 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {SCALE_BANDS.map((band) => (
          <View key={band.key} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <View style={{ width: 10, height: 10, borderRadius: radius.pill, backgroundColor: bandColor(band.key) }} />
            <AppText variant="label" soft>
              {band.key === 'medium' ? t('readinessScreen.scaleMedium') : t(`readiness.${band.key}`)}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

interface DayViewProps {
  days: readonly DayRecord[];
  index: number;
  onWeek: () => void;
}

export function ReadinessDayView({ days, index, onWeek }: DayViewProps): ReactElement | null {
  const { userData, cycle } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const units = useUnits();
  const [methodOpen, setMethodOpen] = useState(false);
  const usual = useUsual();
  const sleepUsual = (value: number | null, baseline: Baseline | null): UsualView | null =>
    value === null
      ? null
      : {
          value,
          range: baseline === null ? null : { low: baseline.low, high: baseline.high },
          limits: baseline === null ? null : { low: formatNumber(baseline.low, 0, language), high: formatNumber(baseline.high, 0, language) },
          status: usualStatus(value, baseline),
          coverage: null,
          learning: null,
          change: null,
        };
  const day = days[index];
  if (day === undefined) return null;

  const pastDay = pastDayOf(days, index);
  const value = visibleReadiness(day).value;
  const target = readinessTarget(day, index, language);
  const contributions = day.readinessContributions;
  const ownRange = isOwnRange(day);
  const scale = contributions ? Math.max(15, ...Object.values(contributions).map((v) => Math.abs(v))) : 15;
  const week = sliceEndingAt(days, 7, index);
  const targetsHidden = loadTargetsHidden(userData.pregnancyPrefs, cycle);
  const aim = targetsHidden ? null : aimAt(days, index);


  const averageLine = (id: ContributorId, value: number | null, baseline: Baseline | null, decimals: number, unit: string | undefined): string | null => {
    if (value === null || baseline === null) return baseline === null ? t('readinessScreen.baselineNone') : null;
    const avg = `${formatNumber(baseline.mean, decimals, language)}${unit === undefined ? '' : unit === '%' ? '%' : ` ${unit}`}`;
    const percent = id === 'hrv' && baseline.mean !== 0;
    const diff = value - baseline.mean;
    const amount = percent ? Math.abs((diff / baseline.mean) * 100) : Math.abs(diff);
    const shown = percent ? `${formatNumber(amount, 0, language)}%` : formatNumber(amount, decimals, language);
    const rounded = Number(formatNumber(amount, percent ? 0 : decimals, 'en'));
    const change = rounded === 0 ? t('readinessScreen.change.same') : t(diff > 0 ? 'readinessScreen.change.higher' : 'readinessScreen.change.lower', { value: shown });
    return t('readinessScreen.avgLine', { avg, change });
  };

  const rows = CONTRIBUTORS.map((spec) => {
    const derived = spec.pick(day);
    const baseline = baselineAt(days, index, spec.key);
    const unit = spec.unit === null ? undefined : t(spec.unit);
    const shown = derived.value === null ? null : formatNumber(derived.value, spec.decimals, language);
    const view = spec.slug === null ? sleepUsual(derived.value, baseline) : usual(spec.slug, days, index);
    return {
      id: spec.id,
      name: termName(spec.term, t),
      value: shown,
      unit: spec.id === 'sleep' ? t('ring.ofMax', { max: 100 }) : unit,
      usual: view,
      line: averageLine(spec.id, derived.value, baseline, spec.decimals, unit),
      level: TERMS[spec.term].level ?? undefined,
      href: withDay(spec.href, pastDay),
      explain: { term: spec.term, index, shown: { value: shown, unit: unit ?? null, reason: derived.reason } },
    };
  });

  const deviation = day.skinTempDeviationC;
  const deviationShown = deviation.value === null ? null : formatTemperatureDelta(deviation.value, units, language);
  rows.push({
    id: 'temp',
    name: termName('skinTemp', t),
    value: deviationShown?.value ?? null,
    unit: deviationShown?.unit,
    usual: usual('temp', days, index),
    line: t('readinessScreen.tempCaption'),
    level: TERMS.skinTempChange.level ?? undefined,
    href: withDay('/health/vital/skin-temperature', pastDay),
    explain: { term: 'skinTempChange', index, shown: { value: deviationShown?.value ?? null, unit: deviationShown?.unit ?? null, reason: deviation.reason } },
  });

  return (
    <>
      <FlagNotice flags={day.flags} />

      <UnusualNightCard days={days} index={index} testID="card-unusual-night" />

      <LoadTargetCard aim={aim} hidden={targetsHidden} load={shownLoad(days, index).value} testID="card-load-target" />

      <SectionTitle title={t('readinessScreen.contributors')} links={[{ label: t('readinessScreen.impactsLink'), onPress: () => router.push('/journal?tab=impacts'), testID: 'link-impacts' }]} />
      <Card testID="card-vs-baseline" style={{ gap: 0, paddingVertical: spacing.xs }}>
        {rows.map((row, i) => (
          <MetricRow
            key={row.id}
            testID={`row-${row.id}`}
            label={row.name}
            value={row.value}
            unit={row.unit}
            usual={row.usual}
            line={row.line}
            level={row.level}
            target={{ ...row.explain, href: row.href }}
            divider={i < rows.length - 1}
          />
        ))}
      </Card>

      <HrvTrendCard days={days} index={index} testID="card-hrv-trend" />

      <Card testID="card-contributions" style={{ gap: spacing.lg }}>
        <View style={{ gap: 2 }}>
          <AppText variant="cardTitle">{t('readiness.contributions')}</AppText>
          <AppText variant="label" muted>
            {t('readiness.contributionsHint')}
          </AppText>
        </View>
        {contributions && value !== null ? (
          <>
            <SignedBar label={termName('hrv', t)} value={contributions.hrv} scale={scale} />
            <SignedBar label={termName('sleepScore', t)} value={contributions.sleep} scale={scale} />
            <SignedBar label={termName('restingHr', t)} value={contributions.rhr} scale={scale} />
            {Math.abs(50 + contributions.hrv + contributions.sleep + contributions.rhr - value) < 1 ? (
              <AppText variant="label" muted numeric testID="contributions-sum">
                {t('readiness.sum', {
                  parts: [contributions.sleep, contributions.rhr, contributions.hrv].map((part) => formatSigned(Math.round(part), 0, language).replace(/^([+−-])/, '$1 ')).join(' '),
                  value: formatNumber(Math.round(value), 0, language),
                })}
              </AppText>
            ) : null}
          </>
        ) : (
          <MissingValue target={target} testID="contributions" />
        )}
      </Card>

      <Card testID="card-week" style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md }}>
          <AppText variant="cardTitle" accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>
            {t('readinessx.last7')}
          </AppText>
          <Pressable testID="link-trends" accessibilityRole="button" hitSlop={8} onPress={onWeek} style={{ minHeight: 32, justifyContent: 'center' }}>
            <AppText variant="link">
              {t('readinessScreen.weekLink')}
            </AppText>
          </Pressable>
        </View>
        <ValueBars
          testID="chart-readiness-week"
          max={100}
          height={64}
          highlight={week.length - 1}
          bars={week.map((d) => {
            const v = visibleReadiness(d).value;
            const rounded = v === null ? null : Math.round(v);
            return { key: d.day, value: rounded, display: rounded === null ? undefined : formatNumber(rounded, 0, language), label: weekdayShort(d.day, language), color: readinessColor(colors, rounded) };
          })}
        />
      </Card>

      <ListGroup>
        <ListRow testID="row-method" title={t('readiness.howTitle')} subtitle={t('readiness.howSub')} onPress={() => setMethodOpen(true)} />
      </ListGroup>

      <LevelNote level={PARITY.readiness} text={t(ownRange ? 'readinessScreen.levelNote' : 'readinessScreen.levelNoteEarlier')} testID="readiness-level" />

      <Sheet visible={methodOpen} onClose={() => setMethodOpen(false)} title={t('readiness.howTitle')} testID="method-sheet">
        <AppText variant="body" soft>
          {t(ownRange ? 'readiness.howBody' : 'readiness.howBodyEarlier')}
        </AppText>
      </Sheet>
    </>
  );
}
