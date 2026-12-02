import { STAGE_VALIDATION } from '@openhoop/analytics';
import type { DayRecord, Derived } from '@openhoop/core';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { compareWithOfficial, type AccuracyMetric } from '@/data/accuracy';
import type { CalculationOption } from '@/data/calculationChoice';
import { useAppData } from '@/data/context';
import { baselineAt, BASELINE_DAYS, type MetricKey } from '@/data/derived';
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

const USUAL_KEY: Partial<Record<TermId, MetricKey>> = { hrv: 'hrv', restingHr: 'restingHr', respiratoryRate: 'respiratoryRate', spo2: 'spo2', skinTemp: 'skinTemp', skinTempChange: 'skinTemp', sleepScore: 'sleepScore' };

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

function measuredText(t: TFunction, term: TermId, day: DayRecord | undefined, derived: Derived | null, night: boolean): string | null {
  if (day === undefined) return null;
  if (STAGE_TERMS.includes(term)) {
    const coverage = day.sleep.stages?.coverage ?? null;
    return coverage === null ? null : t('made.measured.stages', { pct: percent(coverage) });
  }
  if (term === 'load' || term === 'validMinutes' || term === 'loadDose') {
    return day.loadValidMinutes === undefined ? null : t('made.measured.minutes', { minutes: day.loadValidMinutes });
  }
  const coverage = derived?.coverage ?? null;
  if (coverage === null) return null;
  return t(night ? 'made.measured.night' : 'made.measured.day', { pct: percent(coverage) });
}

function leftOutText(t: TFunction, language: Language, term: TermId, days: readonly DayRecord[], index: number, derived: Derived | null): string | null {
  const day = days[index];
  if (day === undefined) return null;
  if (term === 'hrv' || term === 'beatQuality') {
    const share = day.hrvBeatsRejected?.value ?? null;
    const coverage = day.hrv.coverage;
    const beats = share === null ? (day.hrvBeatsRejected === undefined || day.hrvBeatsRejected === null ? null : t('made.left.beatsUnknown')) : t('made.left.beats', { pct: formatNumber(share * 100, 1, language) });
    const gap = coverage === null || coverage >= 1 ? null : t('made.left.signal', { pct: percent(1 - coverage) });
    const parts = [beats, gap].filter((part): part is string => part !== null);
    return parts.length === 0 ? null : parts.join(' ');
  }
  if (term === 'readiness' || USUAL_KEY[term] !== undefined) {
    const from = Math.max(0, index - BASELINE_DAYS);
    const unusual = days.slice(from, index).filter((d) => d.offNight?.flagged === true).length;
    return unusual === 0 ? null : t(countKey(unusual, 'made.left.unusualOne', 'made.left.unusual'), { count: unusual });
  }
  if (derived?.coverage !== null && derived?.coverage !== undefined && derived.coverage < 1) return t('made.left.signal', { pct: percent(1 - derived.coverage) });
  return null;
}

function setAgainstText(t: TFunction, term: TermId, days: readonly DayRecord[], index: number, format: (value: number) => string): string | null {
  if (term === 'readiness') return t('made.against.readiness');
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
  night: boolean;
  format: (value: number) => string;
  exportFile?: MethodExport;
  onChange: (() => void) | null;
}

/** How a value was made, as steps: what the band measured, what was left out, how it was worked out, what it was set against. */
export function MadeCard({ term, index, method, extraLines = [], inUse, basis, night, format, exportFile, onChange }: MadeProps): ReactElement {
  const { t, language } = useT();
  const { days, device } = useAppData();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<'idle' | 'empty' | 'failed'>('idle');
  const day = days[index];
  const derived = day === undefined ? null : termDerived(term, day);
  const measured = measuredText(t, term, day, derived, night);
  const leftOut = leftOutText(t, language, term, days, index, derived);
  const against = setAgainstText(t, term, days, index, format);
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
  const derived = day === undefined ? null : termDerived(term, day);
  const metric = ACCURACY_OF[term] ?? null;
  const comparison = useMemo(() => (metric === null || !userData.vendorUse.accuracy ? null : (compareWithOfficial(days, vendorData).find((c) => c.metric === metric) ?? null)), [metric, days, vendorData, userData.vendorUse.accuracy]);
  const coverage = STAGE_TERMS.includes(term) ? (day?.sleep.stages?.coverage ?? null) : (derived?.coverage ?? null);
  const thisOne = coverage === null ? null : t(coverage >= 0.6 ? (night ? 'made.certain.enoughNight' : 'made.certain.enoughDay') : night ? 'made.certain.thinNight' : 'made.certain.thinDay', { pct: percent(coverage) });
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
  const stageNote = STAGE_TERMS.includes(term)
    ? t('stage.note', { accuracy: Math.round(STAGE_VALIDATION.accuracy * 100), kappa: formatNumber(STAGE_VALIDATION.kappa, 2, language), subjects: STAGE_VALIDATION.subjects })
    : null;
  const rows = [
    { id: 'night', title: t(night ? 'made.certain.night' : 'made.certain.day'), body: thisOne },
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

