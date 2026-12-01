import type { DayRecord, Derived } from '@openhoop/core';
import { router } from 'expo-router';
import { useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { sliceEndingAt } from '@/data/dailyDerived';
import { baselineAt, shownLoad, visibleReadiness, type MetricKey } from '@/data/derived';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { buildingProgress, remaining } from '@/data/progress';
import { aimAt } from '@/data/loadDerived';
import { contributorDelta, isOwnRange, readinessVerdict, type ContributorDelta, type ContributorId } from '@/data/readinessDerived';
import { termName, type TermId } from '@/data/terms';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { formatTemperatureDelta, temperatureDeltaIn, temperatureUnit, useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import type { ChipTone } from '@/ui/Chip';
import { CapRow } from '@/ui/daily/bits';
import { pastDayOf, withDay, type DayRoute } from '@/ui/daily/useDayParam';
import { useExplain, type ExplainTarget } from '@/ui/explain/ExplainProvider';
import { FlagNotice } from '@/ui/FlagNotice';
import { LevelNote } from '@/ui/LevelNote';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { MissingValue } from '@/ui/MetricTile';
import { PARITY } from '@/ui/parity';
import { ContributorRow } from '@/ui/readiness/ContributorRow';
import { weekdayShort } from '@/ui/readiness/format';
import { HrvTrendCard } from '@/ui/readiness/HrvTrendCard';
import { LoadTargetCard } from '@/ui/readiness/LoadTargetCard';
import { UnusualNightCard } from '@/ui/readiness/UnusualNightCard';
import { ScoreRing, type BuildingRing } from '@/ui/ScoreRing';
import { Sheet } from '@/ui/Sheet';
import { SignedBar } from '@/ui/SignedBar';
import { readinessBand, readinessColor, spacing, useTheme } from '@/ui/theme';
import { ValueBars } from '@/ui/ValueBars';

interface ContributorSpec {
  id: ContributorId;
  term: TermId;
  key: MetricKey;
  decimals: number;
  unit: TranslationKey | null;
  href: DayRoute;
  pick: (day: DayRecord) => Derived;
}

const CONTRIBUTORS: readonly ContributorSpec[] = [
  { id: 'hrv', term: 'hrv', key: 'hrv', decimals: 0, unit: 'unit.ms', href: '/health/vital/hrv', pick: (d) => d.hrv },
  { id: 'rhr', term: 'restingHr', key: 'restingHr', decimals: 0, unit: 'unit.bpm', href: '/health/vital/resting-heart-rate', pick: (d) => d.restingHr },
  { id: 'sleep', term: 'sleepScore', key: 'sleepScore', decimals: 0, unit: 'unit.percent', href: '/sleep', pick: (d) => d.sleep.score },
  { id: 'resp', term: 'respiratoryRate', key: 'respiratoryRate', decimals: 1, unit: 'unit.perMin', href: '/health/vital/respiratory-rate', pick: (d) => d.respiratoryRate },
  { id: 'spo2', term: 'spo2', key: 'spo2', decimals: 1, unit: 'unit.percent', href: '/health/vital/blood-oxygen', pick: (d) => d.spo2 },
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
  const verdictText =
    verdict === null
      ? null
      : verdict.band === 'high'
        ? t('readinessScreen.verdict.high')
        : `${verdict.driver === null ? t(`readinessScreen.verdict.plain.${verdict.band}`) : t(`readinessScreen.verdict.driver.${verdict.driver}`)} ${t(`readinessScreen.verdict.advice.${verdict.band}`)}`;
  return (
    <View style={{ alignItems: 'center', gap: 18 }}>
      <ScoreRing
        testID="ring-readiness-detail"
        label={termName('readiness', t)}
        value={value}
        max={100}
        level={PARITY.readiness}
        reason={visible.reason}
        building={building}
        onExplain={() => explain.detail(readinessTarget(day, index, language))}
        color={readinessColor(colors, value)}
        size={200}
        strokeWidth={10}
        unit="%"
        sublabel={band === null || day.readinessCalibrating ? undefined : t(`readiness.${band}`)}
        numberSize={96}
        unitSize={43}
        sublabelSize={13}
        showLabel={false}
      />
      {verdictText === null ? null : (
        <AppText variant="body" soft style={{ textAlign: 'center', maxWidth: 300 }} testID="readiness-verdict">
          {verdictText}
        </AppText>
      )}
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

  const deltaChip = (delta: ContributorDelta | null, format: (amount: number, percent: boolean) => string): { label: string; tone: ChipTone } | null => {
    if (delta === null) return null;
    if (delta.kind === 'normal') return { label: t('readinessScreen.delta.normal'), tone: 'neutral' };
    return { label: t(`readinessScreen.delta.${delta.word}`, { value: format(delta.amount, delta.percent) }), tone: delta.tone };
  };

  const rows = CONTRIBUTORS.map((spec) => {
    const derived = spec.pick(day);
    const baseline = baselineAt(days, index, spec.key);
    const unit = spec.unit === null ? undefined : t(spec.unit);
    const shown = derived.value === null ? null : formatNumber(derived.value, spec.decimals, language);
    const chip = deltaChip(contributorDelta(spec.id, derived.value, baseline), (amount, percent) =>
      percent ? `${formatNumber(amount, 0, language)}%` : formatNumber(amount, spec.decimals, language),
    );
    return {
      id: spec.id,
      name: termName(spec.term, t, true),
      caption: baseline === null ? t('readinessScreen.baselineNone') : t('readinessScreen.baseline', { value: `${formatNumber(baseline.mean, spec.decimals, language)}${unit === undefined ? '' : unit === '%' ? '%' : ` ${unit}`}` }),
      value: shown,
      unit,
      chip,
      href: withDay(spec.href, pastDay),
      explain: { term: spec.term, index, shown: { value: shown, unit: unit ?? null, reason: derived.reason } },
    };
  });

  const deviation = day.skinTempDeviationC;
  const deviationShown = deviation.value === null ? null : formatTemperatureDelta(deviation.value, units, language);
  const tempChip = deltaChip(contributorDelta('temp', day.skinTempC.value, baselineAt(days, index, 'skinTemp')), (amount) => `${formatNumber(temperatureDeltaIn(amount, units), 1, language)} ${temperatureUnit(units)}`);
  rows.push({
    id: 'temp',
    name: termName('skinTempChange', t, true),
    caption: t('readinessScreen.tempCaption'),
    value: deviationShown?.value ?? null,
    unit: deviationShown?.unit,
    chip: tempChip,
    href: withDay('/health/vital/skin-temperature', pastDay),
    explain: { term: 'skinTempChange', index, shown: { value: deviationShown?.value ?? null, unit: deviationShown?.unit ?? null, reason: deviation.reason } },
  });

  return (
    <>
      <FlagNotice flags={day.flags} />

      <UnusualNightCard days={days} index={index} testID="card-unusual-night" />

      <LoadTargetCard aim={aim} hidden={targetsHidden} load={shownLoad(days, index).value} testID="card-load-target" />

      <CapRow title={t('readinessScreen.contributors')} links={[{ label: t('readinessScreen.impactsLink'), onPress: () => router.push('/journal?tab=impacts'), testID: 'link-impacts' }]} />
      <Card testID="card-vs-baseline" style={{ gap: 0, paddingVertical: spacing.xs }}>
        {rows.map((row, i) => (
          <ContributorRow
            key={row.id}
            testID={`row-${row.id}`}
            name={row.name}
            caption={row.caption}
            value={row.value}
            unit={row.unit}
            chip={row.chip}
            href={row.href}
            explain={row.explain}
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
          </>
        ) : (
          <MissingValue target={target} testID="contributions" />
        )}
      </Card>

      <Card testID="card-week" style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md }}>
          <AppText variant="cap" muted accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>
            {t('readinessx.last7')}
          </AppText>
          <Pressable testID="link-trends" accessibilityRole="button" hitSlop={8} onPress={onWeek} style={{ minHeight: 32, justifyContent: 'center' }}>
            <AppText variant="capSmall" muted>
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
