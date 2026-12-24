import { ALGO, CANDIDATE_ALGO, RESP_CLEAR_SHARE, READINESS_NIGHTS, READINESS_V2_NIGHTS, SKIN_V2_NIGHTS, SKIN_V3_NIGHTS, skinNightsWithBoth, stageValidationOf, usesSecondSensor } from '@openhoop/analytics';
import type { DayRecord, Derived } from '@openhoop/core';
import { SKIN_BASELINE_NIGHTS } from '@openhoop/core/calculations';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { compareWithOfficial, type AccuracyMetric } from '@/data/accuracy';
import type { CalculationOption } from '@/data/calculationChoice';
import { useAppData } from '@/data/context';
import { mainNightSpan } from '@/data/dailyDerived';
import { baselineAt, BASELINE_DAYS, type MetricKey } from '@/data/derived';
import { skinNight } from '@/data/progress';
import type { TermId } from '@/data/terms';
import type { Language, ParityLevel } from '@/data/types';
import { countKey, isTranslationKey, type TranslationKey } from '@/i18n';
import { useT, type TFunction } from '@/i18n/useT';
import { formatClock, formatNumber } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Icon, type IconName } from '@/ui/Icon';
import { levelWord } from '@/ui/levelWord';
import { radius, spacing, useTheme } from '@/ui/theme';

export type ExportResult = 'shared' | 'empty';

export interface MethodExport {
  title: string;
  subtitle: string;
  run: () => Promise<ExportResult>;
}

const LEVELS: readonly ParityLevel[] = ['A', 'B', 'C', 'D'];

/** The stored value behind a term on one day, when the day keeps one. */
export function termDerived(term: TermId, day: DayRecord): Derived | null {
  switch (term) {
    case 'hrv':
      return day.hrv;
    case 'restingHr':
      return day.restingHr;
    case 'respiratoryRate':
      return day.respiratoryRate;
    case 'spo2':
      return day.spo2;
    case 'skinTemp':
      return day.skinTempC;
    case 'skinTempChange':
      return day.skinTempDeviationC;
    case 'readiness':
      return day.readiness;
    case 'sleepScore':
      return day.sleep.score;
    case 'sleepNeed':
      return day.sleep.need;
    case 'sleepDebt':
      return day.sleep.debt;
    case 'consistency':
      return day.sleep.consistency;
    case 'sleepRegularity':
      return day.sleep.regularity ?? null;
    case 'sleepBank':
      return day.sleep.bank ?? null;
    case 'hrDip':
      return day.sleep.hrDip ?? null;
    case 'beatQuality':
      return day.hrvBeatsRejected ?? null;
    case 'load':
    case 'loadTarget':
    case 'validMinutes':
      return day.load;
    case 'loadDose':
      return day.loadDose ?? null;
    case 'loadMaxHr':
      return day.loadMaxHr ?? null;
    case 'wearTime':
      return day.worn ?? null;
    default:
      return null;
  }
}

const USUAL_KEY: Partial<Record<TermId, MetricKey>> = { hrv: 'hrv', restingHr: 'restingHr', respiratoryRate: 'respiratoryRate', spo2: 'spo2', skinTemp: 'skinTemp', sleepScore: 'sleepScore' };

/** Terms worked out from the night's recording; their certainty is how much of the time in bed the band recorded. */
const NIGHT_TERMS: readonly TermId[] = ['hrv', 'beatQuality', 'restingHr', 'respiratoryRate', 'spo2', 'skinTemp', 'skinTempChange', 'sleepScore', 'readiness', 'stages', 'restorative', 'latency', 'disturbances'];

/** What each calculation's own coverage counts, where it counts time or readings at all. */
const COVERAGE_LINE: Partial<Record<TermId, TranslationKey>> = {
  hrv: 'made.measured.windows',
  beatQuality: 'made.measured.windows',
  restingHr: 'made.measured.windows',
  respiratoryRate: 'made.measured.breathing',
  spo2: 'made.measured.oxygen',
  skinTemp: 'made.measured.temperature',
  skinTempChange: 'made.measured.temperature',
};

/** Calculations that leave unusual nights out, and over how many usable nights. */
const LEAVES_OUT: Readonly<Record<string, number>> = {
  [ALGO.readiness]: READINESS_NIGHTS,
  [CANDIDATE_ALGO.readiness]: READINESS_V2_NIGHTS,
  [CANDIDATE_ALGO.skinTemp]: SKIN_V2_NIGHTS,
  [CANDIDATE_ALGO.skinTempCorrected]: SKIN_V3_NIGHTS,
};

const STAGE_TERMS: readonly TermId[] = ['stages', 'restorative', 'latency', 'disturbances'];

const ACCURACY_OF: Partial<Record<TermId, AccuracyMetric>> = { readiness: 'readiness', load: 'load', sleepScore: 'sleepScore', hrv: 'hrv', restingHr: 'restingHr', respiratoryRate: 'respiratoryRate', spo2: 'spo2', skinTemp: 'skinTemp' };

const ACCURACY_UNIT: Readonly<Record<AccuracyMetric, TranslationKey | null>> = {
  readiness: null,
  load: null,
  sleepScore: null,
  hrv: 'unit.ms',
  restingHr: 'unit.bpm',
  respiratoryRate: 'unit.perMin',
  spo2: 'unit.percent',
  skinTemp: null,
};

function Step({ icon, title, last, testID, children }: { icon: IconName; title: string; last: boolean; testID: string; children: ReactNode }): ReactElement {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 14, paddingBottom: last ? 0 : spacing.lg }} testID={testID}>
      {last ? null : <View style={{ position: 'absolute', left: 17, top: 36, bottom: 0, width: 2, backgroundColor: colors.surface3 }} />}
      <View style={{ width: 36, height: 36, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={18} color={colors.textSoft} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <AppText variant="name">{title}</AppText>
        {children}
      </View>
    </View>
  );
}

function StepLink({ label, icon, onPress, busy = false, testID }: { label: string; icon: IconName; onPress: () => void; busy?: boolean; testID: string }): ReactElement {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={onPress} testID={testID} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'flex-start' }}>
      {busy ? <ActivityIndicator color={colors.link} /> : <Icon name={icon} size={16} color={colors.link} />}
      <AppText variant="link">{label}</AppText>
    </Pressable>
  );
}

function percent(value: number): number {
  return Math.round(value * 100);
}

/** The share of the time in bed the band recorded, from the night's recorded stretches; null when they are not stored. */
export function recordedShare(day: DayRecord): number | null {
  const span = mainNightSpan(day);
  const runs = day.sleep.stateRuns;
  if (span === null || runs === undefined || runs.length === 0) return null;
  const length = span.offset - span.onset;
  if (length <= 0) return null;
  let covered = 0;
  for (const [start, end] of runs) covered += Math.max(0, Math.min(end, span.offset) - Math.max(start, span.onset));
  return Math.min(1, covered / length);
}

function measuredText(t: TFunction, term: TermId, day: DayRecord | undefined, derived: Derived | null): string | null {
  if (day === undefined) return null;
  if (term === 'load' || term === 'validMinutes' || term === 'loadDose') {
    return day.loadValidMinutes === undefined ? null : t('made.measured.minutes', { minutes: day.loadValidMinutes });
  }
  if (term === 'movingMinutes') return day.moving ? t('made.measured.moving', { minutes: day.moving.measuredMin }) : null;
  if (!NIGHT_TERMS.includes(term)) return null;
  const recorded = recordedShare(day);
  const parts = [recorded === null ? null : t('made.measured.recorded', { pct: percent(recorded) })];
  if (STAGE_TERMS.includes(term)) {
    const coverage = day.sleep.stages?.coverage ?? null;
    parts.push(coverage === null ? null : t('made.measured.stages', { pct: percent(coverage) }));
  } else {
    const line = COVERAGE_LINE[term];
    const coverage = derived?.coverage ?? null;
    parts.push(line === undefined || coverage === null ? null : t(line, { pct: percent(coverage) }));
  }
  const text = parts.filter((part): part is string => part !== null);
  return text.length === 0 ? null : text.join(' ');
}

/** Unusual nights among the ones a calculation looked back over; zero for calculations that use every night. */
function unusualLeftOut(term: TermId, days: readonly DayRecord[], index: number, derived: Derived | null): number {
  const earlier = days.slice(0, Math.max(0, index));
  if (term === 'readiness') {
    const window = derived === null ? undefined : LEAVES_OUT[derived.algo];
    if (window === undefined) return 0;
    let kept = 0;
    let flagged = 0;
    for (let i = earlier.length - 1; i >= 0 && kept < window; i--) {
      const night = earlier[i];
      if (night === undefined || night.hrv.value === null || night.sleep.score.value === null || night.restingHr.value === null) continue;
      if (night.offNight?.flagged === true) flagged++;
      else kept++;
    }
    return flagged;
  }
  if (term === 'skinTempChange') {
    const window = derived === null ? undefined : LEAVES_OUT[derived.algo];
    return window === undefined ? 0 : earlier.slice(-window).filter((d) => d.offNight?.flagged === true && d.skinTempC.value !== null).length;
  }
  if (USUAL_KEY[term] === undefined) return 0;
  return days.slice(Math.max(0, index - BASELINE_DAYS), index).filter((d) => d.offNight?.flagged === true).length;
}

function leftOutText(t: TFunction, language: Language, term: TermId, days: readonly DayRecord[], index: number, derived: Derived | null): string | null {
  const day = days[index];
  if (day === undefined) return null;
  const parts: (string | null)[] = [];
  if (term === 'hrv' || term === 'beatQuality') {
    const share = day.hrvBeatsRejected?.value ?? null;
    parts.push(share === null ? (day.hrvBeatsRejected === undefined || day.hrvBeatsRejected === null ? null : t('made.left.beatsUnknown')) : t('made.left.beats', { pct: formatNumber(share * 100, 1, language) }));
  }
  if (term === 'spo2' && derived?.coverage !== null && derived?.coverage !== undefined && derived.coverage < 1) parts.push(t('made.left.oxygen', { pct: percent(1 - derived.coverage) }));
  const unusual = unusualLeftOut(term, days, index, derived);
  if (unusual > 0) parts.push(t(countKey(unusual, 'made.left.unusualOne', 'made.left.unusual'), { count: unusual }));
  const text = parts.filter((part): part is string => part !== null);
  return text.length === 0 ? null : text.join(' ');
}

/** The skin temperature a night's change is measured from: the mean of the last nights in version 1, the median without unusual nights in version 2, a line through the second sensor's temperatures in version 3. */
function skinBaselineText(t: TFunction, days: readonly DayRecord[], index: number, derived: Derived | null): string {
  const earlier = days.slice(0, Math.max(0, index));
  if (derived?.algo === CANDIDATE_ALGO.skinTemp) {
    const count = earlier.slice(-SKIN_V2_NIGHTS).filter((d) => d.offNight?.flagged !== true && d.skinTempC.value !== null).length;
    return t('made.against.skinMedian', { count });
  }
  if (derived !== null && usesSecondSensor(derived.algo)) return t('made.against.skinSecond', { count: skinNightsWithBoth(earlier.map(skinNight)).length });
  const count = Math.min(SKIN_BASELINE_NIGHTS, earlier.filter((d) => d.skinTempC.value !== null).length);
  return t('made.against.skinMean', { count });
}

function setAgainstText(t: TFunction, term: TermId, days: readonly DayRecord[], index: number, derived: Derived | null, format: (value: number) => string): string | null {
  if (term === 'readiness') return t('made.against.readiness');
  if (term === 'skinTempChange') return derived?.value === null || derived === null ? t('made.against.learning') : skinBaselineText(t, days, index, derived);
  const key = USUAL_KEY[term];
  if (key === undefined) return null;
  const baseline = baselineAt(days, index, key);
  if (baseline === null) return t('made.against.learning');
  return t('made.against.usual', { count: baseline.count, low: format(baseline.low), high: format(baseline.high), avg: format(baseline.mean) });
}

interface MadeProps {
  term: TermId;
  index: number;
  method: string;
  extraLines?: readonly string[];
  inUse: CalculationOption | null;
  basis: string | null;
  format: (value: number) => string;
  exportFile?: MethodExport;
  onChange: (() => void) | null;
}

/** How a value was made, as steps: what the band measured, what was left out, how it was worked out, what it was set against. */
export function MadeCard({ term, index, method, extraLines = [], inUse, basis, format, exportFile, onChange }: MadeProps): ReactElement {
  const { t, language } = useT();
  const { days, device } = useAppData();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<'idle' | 'empty' | 'failed'>('idle');
  const day = days[index];
  const derived = day === undefined ? null : termDerived(term, day);
  const measured = measuredText(t, term, day, derived);
  const leftOut = leftOutText(t, language, term, days, index, derived);
  const against = setAgainstText(t, term, days, index, derived, format);
  const latest = index === days.length - 1;
  const made = latest && device.lastSyncAt !== null && day !== undefined ? t('made.when', { time: formatClock(device.lastSyncAt, day.tzOffsetS) }) : t('made.whenDay');
  const runExport = async (): Promise<void> => {
    if (exportFile === undefined) return;
    setBusy(true);
    setOutcome('idle');
    try {
      const result = await exportFile.run();
      setOutcome(result === 'empty' ? 'empty' : 'idle');
    } catch {
      setOutcome('failed');
    }
    setBusy(false);
  };
  const ownLine = derived === null ? null : `calc.${derived.algo}.line`;
  const worked = inUse !== null ? `${t(inUse.name)}. ${t(inUse.line)}` : ownLine !== null && isTranslationKey(ownLine) ? t(ownLine) : method;
  const steps: { id: string; icon: IconName; title: string; body: ReactNode }[] = [
    {
      id: 'measured',
      icon: 'band',
      title: t('made.step.measured'),
      body: (
        <>
          <AppText variant="body" soft>
            {measured ?? t('made.measured.none')}
          </AppText>
          {exportFile === undefined ? null : (
            <>
              <StepLink label={exportFile.title} icon="download" onPress={() => void runExport()} busy={busy} testID="method-export" />
              <AppText variant="label" muted testID="method-export-row">
                {outcome === 'failed' ? t('vital.export.failed') : outcome === 'empty' ? t('vital.export.empty') : exportFile.subtitle}
              </AppText>
            </>
          )}
        </>
      ),
    },
    ...(leftOut === null
      ? []
      : [{ id: 'left', icon: 'filter' as IconName, title: t('made.step.left'), body: <AppText variant="body" soft testID="row-beats-set-aside">{leftOut}</AppText> }]),
    {
      id: 'worked',
      icon: 'gear',
      title: t('made.step.worked'),
      body: (
        <>
          <AppText variant="body" soft testID="method-calculation">
            {worked}
          </AppText>
          {extraLines.map((line, i) => (
            <AppText key={line} variant="label" soft testID={`made-line-${i}`}>
              {line}
            </AppText>
          ))}
          {onChange === null ? null : <StepLink label={t('made.change')} icon="edit" onPress={onChange} testID="about-calculation-change" />}
        </>
      ),
    },
    ...(against === null ? [] : [{ id: 'against', icon: 'target' as IconName, title: t('made.step.against'), body: <AppText variant="body" soft>{against}</AppText> }]),
  ];
  return (
    <Card style={{ gap: 14 }} testID="about-made">
      <AppText variant="sheetHeading" accessibilityRole="header">
        {t('made.title')}
      </AppText>
      <View>
        {steps.map((step, i) => (
          <Step key={step.id} icon={step.icon} title={step.title} last={i === steps.length - 1} testID={`made-${step.id}`}>
            {step.body}
          </Step>
        ))}
      </View>
      <AppText variant="label" muted testID="about-basis">
        {basis === null ? made : `${made} ${t('explain.basedOn', { sources: basis })}`}
      </AppText>
    </Card>
  );
}

/** How clearly breathing showed in the beat intervals of the night, and what that meant for the error in the test. The test was done with the default calculation only. */
function breathingText(t: TFunction, term: TermId, day: DayRecord | undefined): string | null {
  const share = day?.respiratoryClearShare?.value ?? null;
  if (term !== 'respiratoryRate' || share === null || day?.respiratoryRate.algo === CANDIDATE_ALGO.respiratory) return null;
  const pct = percent(share);
  const limit = percent(RESP_CLEAR_SHARE);
  return t(pct >= limit ? 'made.certain.breathingClear' : 'made.certain.breathingThin', { pct, limit });
}

interface CertainProps {
  term: TermId;
  level: ParityLevel | null;
  index: number;
  notes: readonly string[];
  night: boolean;
}

/** How certain a value is: the four levels with this one marked, this night's signal, a check against the official export, and what to keep in mind. */
export function CertainCard({ term, level, index, notes, night }: CertainProps): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { days, vendorData, userData } = useAppData();
  const day = days[index];
  const metric = ACCURACY_OF[term] ?? null;
  const comparison = useMemo(() => (metric === null || !userData.vendorUse.accuracy ? null : (compareWithOfficial(days, vendorData).find((c) => c.metric === metric) ?? null)), [metric, days, vendorData, userData.vendorUse.accuracy]);
  const recorded = day === undefined || !NIGHT_TERMS.includes(term) ? null : recordedShare(day);
  const thisOne = recorded === null ? null : t(recorded >= 0.6 ? 'made.certain.recordedEnough' : 'made.certain.recordedThin', { pct: percent(recorded) });
  const unit = metric === null ? null : ACCURACY_UNIT[metric];
  const checked =
    metric === null
      ? null
      : comparison === null || comparison.meanAbsError === null
        ? t('made.certain.notChecked')
        : t(countKey(comparison.pairs, 'made.certain.checkedOne', 'made.certain.checked'), {
            count: comparison.pairs,
            error: `${formatNumber(comparison.meanAbsError, comparison.meanAbsError < 10 ? 1 : 0, language)}${unit === null ? '' : ` ${t(unit)}`}`,
          });
  const validation = stageValidationOf(day?.sleep.stages?.algo);
  const stageNote = STAGE_TERMS.includes(term)
    ? t('stage.note', { accuracy: Math.round(validation.accuracy * 100), kappa: formatNumber(validation.kappa, 2, language), subjects: validation.subjects })
    : null;
  const rows = [
    { id: 'night', title: t(night ? 'made.certain.night' : 'made.certain.day'), body: thisOne },
    { id: 'breathing', title: t('made.certain.breathing'), body: breathingText(t, term, day) },
    { id: 'checked', title: t('made.certain.checkedTitle'), body: checked ?? stageNote },
    { id: 'know', title: t('made.certain.know'), body: notes.length === 0 ? null : notes.join(' ') },
  ].filter((row): row is { id: string; title: string; body: string } => row.body !== null);
  return (
    <Card style={{ gap: 10 }} testID="about-level">
      <AppText variant="sheetHeading" accessibilityRole="header">
        {t('made.certain.title')}
      </AppText>
      <View style={{ marginHorizontal: -12, gap: 2 }} testID="detail-level">
        {LEVELS.map((letter) => {
          const active = letter === level;
          return (
            <View
              key={letter}
              accessible
              accessibilityLabel={`${t('level.label', { level: letter })}: ${levelWord(t, letter)}. ${t(`made.level.${letter}`)}${active ? `. ${t('made.thisOne')}` : ''}`}
              testID={active ? 'detail-level-active' : undefined}
              style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: active ? colors.surfaceAlt : 'transparent' }}>
              <View style={{ width: 28, height: 28, borderRadius: radius.pill, backgroundColor: active ? colors.primary : colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                <AppText variant="label" color={active ? colors.primaryOn : colors.textSoft} style={{ fontWeight: '700' }}>
                  {letter}
                </AppText>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: spacing.sm }}>
                  <AppText variant="name" color={active ? colors.text : colors.textSoft}>
                    {levelWord(t, letter)}
                  </AppText>
                  {active ? (
                    <AppText variant="label" style={{ fontWeight: '600' }}>
                      {t('made.thisOne')}
                    </AppText>
                  ) : null}
                </View>
                <AppText variant="label" color={active ? colors.textSoft : colors.textMuted}>
                  {t(`made.level.${letter}`)}
                </AppText>
              </View>
            </View>
          );
        })}
      </View>
      <View>
        {rows.map((row) => (
          <View key={row.id} testID={`certain-${row.id}`} style={{ gap: 2, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border }}>
            <AppText variant="name">{row.title}</AppText>
            <AppText variant="body" soft>
              {row.body}
            </AppText>
          </View>
        ))}
      </View>
    </Card>
  );
}

