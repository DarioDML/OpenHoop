import { usesSecondSensor } from '@openhoop/analytics';
import type { DayRecord, Derived } from '@openhoop/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Pressable, ScrollView, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';

import { useAppData } from '@/data/context';
import { shareCsvFile } from '@/data/csvShare';
import { VITAL_FOLDER } from '@/data/shareFolders';
import { usesChosenCalculation } from '@/data/calculationChoice';
import { indexOfDay, singleParam } from '@/data/dailyDerived';
import { baselineAt, mean, percentFromBaseline, rangeStatus, type Baseline } from '@/data/derived';
import { beatIntervalsFileName, insidePeriods, joinCsv, nightlyCsv, nightSeriesFileName, seriesCsv, slottedWithin } from '@/data/nightSeries';
import { TERMS, termName } from '@/data/terms';
import type { Language, Units } from '@/data/types';
import { useViewBounds, useViewRange } from '@/data/ViewRangeProvider';
import { hasPreviousRange, rangeLabel, rangeWindow, stepDay, type RangeKey, type RangeWindow } from '@/data/viewRange';
import { chartSeries, monthlyMeans, nightsCounted, nightsIn, stretchesOutside, summarize, type NightValue } from '@/data/vitalWindow';
import { countKey } from '@/i18n';
import { useT, type TFunction } from '@/i18n/useT';
import { formatNumber, formatShortDay, formatSigned } from '@/lib/format';
import { formatTemperatureDelta, temperatureDeltaIn, temperatureIn, temperatureRangeIn, unitText, useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip, Pill, type ChipTone } from '@/ui/Chip';
import { NoDataPage, Page } from '@/ui/daily/bits';
import { METRIC_SLUGS, METRIC_SPECS, VITAL_OF_METRIC, isVitalSlug, metricOfVital, vitalRoute, type MetricSlug, type MetricSpec } from '@/ui/daily/metrics';
import { withDay } from '@/ui/daily/useDayParam';
import { madeTarget as madeOpen, useExplain, useMissing, type ExplainTarget } from '@/ui/explain/ExplainProvider';
import { missingStatus } from '@/ui/explain/whyText';
import type { ExportResult, MethodExport } from '@/ui/explain/MadeSections';
import { NightCurveCard, type NightSpan } from '@/ui/health/NightCurveCard';
import { Spo2WeekCard } from '@/ui/health/Spo2WeekCard';
import { useNightCurve } from '@/ui/health/useNightCurve';
import { LevelNote } from '@/ui/LevelNote';
import { LineChart } from '@/ui/LineChart';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { tile } from '@/ui/manage/tiles';
import { Num } from '@/ui/Num';
import { RangeBar } from '@/ui/range/RangeBar';
import { radius, spacing, useTheme } from '@/ui/theme';
import { HrvTrendCard } from '@/ui/readiness/HrvTrendCard';
import { Icon } from '@/ui/Icon';
import { UsualBar } from '@/ui/UsualBar';
import { usualSentence } from '@/ui/usualText';
import { IconButton } from '@/ui/TopBar';

const SPO2_CLAMP = { max: 100 } as const;

const CURVE_COLUMN: Readonly<Record<MetricSlug, string>> = { hrv: 'hrv_ms', rhr: 'heart_rate_bpm', resp: 'resp_per_min', spo2: 'spo2_pct', temp: 'skin_temp' };
const NIGHTLY_COLUMN: Readonly<Record<MetricSlug, string>> = { hrv: 'hrv_ms', rhr: 'resting_hr_bpm', resp: 'resp_per_min', spo2: 'spo2_pct', temp: 'skin_temp' };

function column(base: string, metric: MetricSlug, units: Units): string {
  return metric === 'temp' ? `${base}_${units === 'imperial' ? 'f' : 'c'}` : base;
}

function scrollChipsTo(scroller: ScrollViewInstance | null, x: number): void {
  scroller?.scrollTo({ x: Math.max(0, x - spacing.lg), animated: false });
}

interface Display {
  value: (v: number) => number;
  band: (b: Baseline) => Baseline;
  text: (v: number) => string;
  withUnit: (text: string) => string;
  unit: string;
  minSpan: number;
}

function displayFor(spec: MetricSpec, units: Units, language: Language, t: TFunction): Display {
  const temp = spec.slug === 'temp';
  const unit = unitText(spec.unit, units, t);
  const value = (v: number): number => (temp ? temperatureIn(v, units) : v);
  return {
    value,
    band: (b) => (temp ? temperatureRangeIn(b, units) : b),
    text: (v) => formatNumber(value(v), spec.decimals, language),
    withUnit: (text) => (unit === '%' ? `${text}%` : `${text} ${unit}`),
    unit,
    minSpan: temp ? temperatureDeltaIn(spec.minSpan, units) : spec.minSpan,
  };
}

function MissingHero({ target, text }: { target: ExplainTarget; text?: string }) {
  const { t, language } = useT();
  const explain = useExplain();
  const missing = useMissing(target);
  const status = text ?? (missing === null ? t('why.noNumber') : missingStatus(t, language, missing, 'row'));
  return (
    <Pressable accessibilityRole="button" testID="metric-why" onPress={() => explain.why(target)} style={{ minHeight: 44, justifyContent: 'center' }}>
      <AppText variant="cardTitle" muted testID="metric-reason">
        {`${status} ›`}
      </AppText>
    </Pressable>
  );
}

function statusChip(t: TFunction, language: Language, value: number | null, baseline: Baseline | null, display: Display, temp: boolean, units: Units): { label: string; tone: ChipTone } | null {
  if (value === null) return null;
  if (baseline === null) return { label: t('usual.learningShort'), tone: 'neutral' };
  const status = rangeStatus(value, baseline) ?? 'within';
  const sentence = usualSentence(t, status, { low: display.text(baseline.low), high: display.text(baseline.high) });
  const pct = percentFromBaseline(value, baseline);
  const diff = value - baseline.mean;
  const gap = temp ? `${formatNumber(temperatureDeltaIn(Math.abs(diff), units), 1, language)} ${display.unit}` : `${formatNumber(Math.abs(pct ?? 0), 0, language)}%`;
  const rounded = temp ? Math.abs(temperatureDeltaIn(diff, units)) < 0.05 : Math.round(Math.abs(pct ?? 0)) === 0;
  const versus = rounded ? t('vital.status.atAverage') : t(diff > 0 ? 'vital.status.aboveAverage' : 'vital.status.belowAverage', { value: gap });
  return { label: `${sentence}, ${versus}`, tone: 'neutral' };
}

function BaselineCard({ baseline, pct, display, temp, index }: { baseline: Baseline | null; pct: number | null; display: Display; temp: boolean; index: number }) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const explain = useExplain();
  return (
    <Card style={{ gap: spacing.md }} testID="card-baseline">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('explain.whatIs', { name: t('vital.usual.title') })}
        onPress={() => explain.about({ term: 'normalRange', index, shown: null })}
        testID="baseline-name"
        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md, minHeight: 44 }}>
        <AppText variant="cardTitle" style={{ flexShrink: 1 }}>
          {t('vital.usual.title')}
        </AppText>
        {baseline ? (
          <Num size={22} unit={display.unit} unitSize={13} unitColor={colors.textMuted} testID="baseline-range">
            {`${display.text(baseline.low)}–${display.text(baseline.high)}`}
          </Num>
        ) : null}
      </Pressable>
      {baseline ? (
        <View style={{ gap: 4 }}>
          <AppText variant="label" soft testID="baseline-mean">
            {t(countKey(baseline.count, 'vital.usual.bodyOne', 'vital.usual.body'), { count: baseline.count, avg: display.withUnit(display.text(baseline.mean)) })}
          </AppText>
          {pct === null || temp ? null : (
            <AppText variant="label" muted testID="baseline-pct">
              {Math.round(pct) === 0 ? t('daily.vsBaselineSame') : t(pct > 0 ? 'vital.usual.above' : 'vital.usual.below', { value: formatNumber(Math.abs(Math.round(pct)), 0, language) })}
            </AppText>
          )}
        </View>
      ) : (
        <AppText variant="body" muted testID="baseline-none">
          {t('metricDetail.baselineNone')}
        </AppText>
      )}
      <AppText variant="caption" muted testID="vital-range-footnote">
        {t('health.vitals.footnote')}
      </AppText>
    </Card>
  );
}

function monthName(key: string, language: Language): string {
  const [year, month] = key.split('-').map(Number);
  return new Intl.DateTimeFormat(language === 'nl' ? 'nl-NL' : 'en-GB', { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, 1)));
}

function RangeBody({ nights, days, spec, window, range, display, total }: { nights: NightValue[]; days: readonly DayRecord[]; spec: MetricSpec; window: RangeWindow; range: RangeKey; display: Display; total: number }) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const summary = summarize(nights, total);
  const weekly = range === '6m' || range === 'year' || range === 'all';
  const series = chartSeries(nights, range).map((v) => (v === null ? null : display.value(v)));
  const last = [...nights].reverse().find((n) => n.value !== null);
  const baseline = last === undefined ? null : baselineAt(days, last.index, spec.key);
  const stretches = stretchesOutside(days, spec.key, nights);
  const first = nights[0];
  const end = nights[nights.length - 1];
  return (
    <>
      <Card style={{ gap: spacing.md }} testID="vital-range-card">
        <AppText variant="cardTitle">
          {t(weekly ? 'vital.range.weekly' : 'vital.range.nightly')}
        </AppText>
        {summary.measured === 0 ? (
          <AppText variant="label" muted testID="vital-range-empty">
            {t('vital.range.none', { label: rangeLabel(window, range, language) })}
          </AppText>
        ) : (
          <LineChart
            testID="vital-range-chart"
            data={series}
            color={colors.text}
            minSpan={display.minSpan}
            clamp={spec.slug === 'spo2' ? SPO2_CLAMP : undefined}
            band={baseline === null ? null : display.band(baseline)}
            formatTick={(v) => formatNumber(v, spec.decimals, language)}
            emptyLabel={t('trends.noValues')}
            startLabel={first === undefined ? undefined : formatShortDay(first.day, language)}
            endLabel={end === undefined ? undefined : formatShortDay(end.day, language)}
          />
        )}
        <AppText variant="caption" muted testID="vital-range-note">
          {baseline !== null && summary.measured > 0 ? `${t('metricDetail.bandNote')} ${t('health.vitals.footnote')}` : t('health.vitals.footnote')}
        </AppText>
      </Card>
      {weekly && summary.measured > 0 ? (
        <ListGroup title={t('vital.range.monthly')}>
          {monthlyMeans(nights).map((m) => (
            <ListRow key={m.key} testID={`vital-month-${m.key}`} title={monthName(m.key, language)} value={m.mean === null ? '–' : display.withUnit(display.text(m.mean))} />
          ))}
        </ListGroup>
      ) : null}
      <ListGroup>
        <ListRow
          testID="vital-highest"
          title={t('vital.range.highest')}
          subtitle={summary.highest === null ? undefined : formatShortDay(summary.highest.day, language)}
          value={summary.highest === null ? '–' : display.withUnit(display.text(summary.highest.value))}
        />
        <ListRow
          testID="vital-lowest"
          title={t('vital.range.lowest')}
          subtitle={summary.lowest === null ? undefined : formatShortDay(summary.lowest.day, language)}
          value={summary.lowest === null ? '–' : display.withUnit(display.text(summary.lowest.value))}
        />
        <ListRow testID="vital-measured" title={t('vital.range.measured')} value={t('vital.range.measuredValue', { measured: summary.measured, total: summary.total })} />
      </ListGroup>
      <ListGroup title={t('vital.range.stretches')}>
        {stretches.length === 0 ? (
          <ListRow testID="vital-stretch-none" title={t('vital.range.noStretch')} />
        ) : (
          stretches.map((s) => (
            <ListRow
              key={s.from}
              testID={`vital-stretch-${s.from}`}
              title={t(s.status === 'below' ? 'vital.range.below' : 'vital.range.above', { from: formatShortDay(s.from, language), to: formatShortDay(s.to, language) })}
              subtitle={t('vital.range.inARow', { count: s.nights })}
              chip={<Chip label={t(s.status === 'below' ? 'vital.range.low' : 'vital.range.high')} tone="warning" small />}
            />
          ))
        )}
      </ListGroup>
    </>
  );
}

function nightSpanOf(day: DayRecord): NightSpan | null {
  const main = day.sleep.periods.filter((p) => !p.nap);
  if (main.length === 0) return null;
  const periods = main.map((p) => ({ from: p.onset, to: p.offset + 1 })).sort((a, b) => a.from - b.from);
  return { from: Math.min(...periods.map((p) => p.from)), to: Math.max(...periods.map((p) => p.to)), tzOffsetS: day.tzOffsetS, periods };
}

function alsoReadiness(t: TFunction, language: Language, metric: MetricSlug, day: DayRecord | undefined): string {
  const points = metric === 'hrv' ? day?.readinessContributions?.hrv : metric === 'rhr' ? day?.readinessContributions?.rhr : undefined;
  if (points === undefined) return t('vital.also.readinessRow');
  return t('vital.also.readinessPoints', { points: formatSigned(Math.round(points), 0, language) });
}

export default function VitalScreen() {
  const params = useLocalSearchParams<{ vital?: string | string[] }>();
  const app = useAppData();
  const { days } = app;
  const { t, language } = useT();
  const explain = useExplain();
  const { colors } = useTheme();
  const units = useUnits();
  const { day: viewDay, range, window, isLatest } = useViewRange();
  const { first, latest } = useViewBounds();
  const slug = singleParam(params.vital);
  const metric: MetricSlug = isVitalSlug(slug) ? metricOfVital(slug) : 'hrv';
  const index = indexOfDay(days, viewDay);
  const day = days[index];
  const span: NightSpan | null = day === undefined ? null : nightSpanOf(day);
  const curve = useNightCurve(metric, range === 'day' ? span : null);
  const chipsRef = useRef<ScrollViewInstance>(null);
  const chipX = useRef(new Map<string, number>());
  useEffect(() => {
    const x = slug === null ? undefined : chipX.current.get(slug);
    if (x !== undefined) scrollChipsTo(chipsRef.current, x);
  }, [slug]);

  if (!isVitalSlug(slug)) return <NoDataPage title={t('metricDetail.title')} body={t('metricDetail.unknown')} />;

  const spec = METRIC_SPECS[metric];
  const temp = metric === 'temp';
  const title = termName(spec.term, t);
  const display = displayFor(spec, units, language, t);
  const pastDay = isLatest ? null : viewDay;
  const derived: Derived | null = day === undefined ? null : spec.pick(day);
  const baseline = index >= 0 ? baselineAt(days, index, spec.key) : null;
  const valueText = derived?.value === null || derived === null ? null : display.text(derived.value);
  const target: ExplainTarget = { term: spec.term, index, shown: { value: valueText, unit: display.unit, reason: derived?.reason ?? 'no-data' }, href: null };
  const deviation = temp && day !== undefined ? day.skinTempDeviationC : null;
  const deviationShown = deviation === null || deviation.value === null ? null : formatTemperatureDelta(deviation.value, units, language);
  const heroValue = temp ? (deviationShown?.value ?? null) : valueText;
  const heroUnit = temp ? (deviationShown?.unit ?? display.unit) : display.unit;
  const heroTarget: ExplainTarget = temp ? { term: 'skinTempChange', index, shown: { value: heroValue, unit: heroUnit, reason: deviation?.reason ?? 'no-data' }, href: null } : target;
  const measuredChip = statusChip(t, language, derived?.value ?? null, baseline, display, temp, units);
  // The range is of the measured temperature, so next to a corrected change it has to say so.
  const chip = measuredChip !== null && baseline !== null && deviation?.value != null && usesSecondSensor(deviation.algo) ? { ...measuredChip, label: t('vital.status.measured', { status: measuredChip.label }) } : measuredChip;
  const pct = percentFromBaseline(derived?.value ?? null, baseline);

  const nights = range === 'day' ? [] : nightsIn(days, window, spec.key);
  const total = nightsCounted(window, first, latest);
  const rangeMean = mean(nights.map((n) => n.value));
  const previous = rangeWindow(stepDay(viewDay, range, -1), range);
  const previousMean = range === 'day' || !hasPreviousRange(range) ? null : mean(nightsIn(days, previous, spec.key).map((n) => n.value));
  const dayLabel = formatShortDay(viewDay, language);

  const curveData = span === null ? [] : slottedWithin(curve.points, span.periods, span.from, span.to).map((v) => (v === null ? null : display.value(v)));
  const curveReason = span === null ? t('vital.curve.noNight') : curve.failed ? t('vital.curve.failed') : !curve.loading && curveData.every((v) => v === null) ? t('vital.curve.none') : null;
  const calcNote = range === 'day' && curveReason === null && metric === 'resp' && usesChosenCalculation(spec.term, app.algoChoices) ? t('vital.curve.otherCalc') : null;
  const hint = TERMS[spec.term].hint;
  const curveBand = metric === 'rhr' || baseline === null ? null : display.band(baseline);

  const coverageAt = (at: number): number | null => {
    const night = days[at];
    return night === undefined ? null : spec.pick(night).coverage;
  };
  const share = async (name: string, csv: string): Promise<ExportResult> => {
    await shareCsvFile(VITAL_FOLDER, name, csv);
    return 'shared';
  };
  const exportFile: MethodExport =
    range !== 'day'
      ? {
          title: t('vital.export.range'),
          subtitle: t('vital.export.rangeSub', { label: rangeLabel(window, range, language) }),
          run: async () => {
            if (!nights.some((n) => n.value !== null)) return 'empty';
            const rows = nights.map((n) => ({ day: n.day, value: n.value === null ? null : display.value(n.value), coverage: coverageAt(n.index) }));
            return share(nightSeriesFileName(VITAL_OF_METRIC[metric], `${nights[0]?.day ?? window.from}-${nights[nights.length - 1]?.day ?? window.to}`), nightlyCsv(column(NIGHTLY_COLUMN[metric], metric, units), rows));
          },
        }
      : metric === 'hrv'
        ? {
            title: t('vital.export.beats'),
            subtitle: t('vital.export.beatsSub'),
            run: async () => {
              if (span === null || day === undefined) return 'empty';
              const csv = joinCsv(await Promise.all(span.periods.map((p) => app.beatIntervalsCsv(p.from, p.to))));
              return csv.trimEnd().split('\r\n').length <= 1 ? 'empty' : share(beatIntervalsFileName(day.day), csv);
            },
          }
        : {
            title: t('vital.export.curve'),
            subtitle: t('vital.export.curveSub'),
            run: async () => {
              const inside = span === null ? [] : curve.points.filter((p) => insidePeriods(p.t, span.periods));
              if (span === null || day === undefined || inside.length === 0) return 'empty';
              const points = inside.map((p) => ({ t: p.t, value: Math.round(display.value(p.value) * 100) / 100 }));
              return share(nightSeriesFileName(VITAL_OF_METRIC[metric], day.day), seriesCsv(column(CURVE_COLUMN[metric], metric, units), points, () => span.tzOffsetS));
            },
          };

  const heroLabel = (() => {
    if (range !== 'day') return t(`vital.avg.${range}`);
    if (temp) return isLatest ? t('metricDetail.lastNightNamed', { name: termName('skinTempChange', t) }) : t('vital.nightOfNamed', { name: termName('skinTempChange', t), day: dayLabel });
    return isLatest ? t('metricDetail.lastNight') : t('vital.nightOf', { day: dayLabel });
  })();
  const rangeDelta = rangeMean !== null && previousMean !== null ? display.value(rangeMean) - display.value(previousMean) : null;

  const madeLines = [range === 'day' ? null : t('vital.method.coverageRange', { measured: nights.filter((n) => n.value !== null).length, total }), calcNote].filter((line): line is string => line !== null);
  const made: ExplainTarget = { ...heroTarget, exportFile, madeLines };
  return (
    <Page
      title={title}
      tint="recovery"
      right={<IconButton icon="info" label={t('explain.whatIs', { name: title })} onPress={() => explain.about(target)} testID="metric-about" />}
      testID={`vital-${slug}`}
      hero={
        <View style={{ gap: spacing.lg }}>
          <ScrollView ref={chipsRef} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }} testID="vital-chips" accessibilityLabel={t('vital.switch')}>
            {METRIC_SLUGS.map((s) => (
              <View
                key={s}
                testID={`pill-wrap-${VITAL_OF_METRIC[s]}`}
                onLayout={(event: LayoutChangeEvent) => {
                  chipX.current.set(VITAL_OF_METRIC[s], event.nativeEvent.layout.x);
                  if (VITAL_OF_METRIC[s] === slug) scrollChipsTo(chipsRef.current, event.nativeEvent.layout.x);
                }}>
                <Pill testID={`pill-${VITAL_OF_METRIC[s]}`} label={termName(METRIC_SPECS[s].term, t, true)} selected={s === metric} onPress={() => router.replace(withDay(vitalRoute(s), pastDay))} />
              </View>
            ))}
          </ScrollView>
          <RangeBar />
          <View style={{ gap: spacing.sm }}>
            <AppText variant="name" soft testID="metric-hero-name">
              {heroLabel}
            </AppText>
            {hint === null ? null : (
              <AppText variant="label" muted testID="vital-hint">
                {t(hint)}
              </AppText>
            )}
            {range === 'day' ? (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.md }}>
                  {heroValue === null ? (
                    <MissingHero target={heroTarget} />
                  ) : (
                    <Num size={80} unit={heroUnit} unitSize={32} unitColor={colors.textMuted} testID="metric-value">
                      {heroValue}
                    </Num>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('made.open', { name: title })}
                    onPress={() => explain.detail(madeOpen(made))}
                    testID="metric-made"
                    style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, opacity: pressed ? 0.8 : 1 })}>
                    <Icon name="info" size={18} color={colors.textSoft} />
                    <AppText variant="label" style={{ fontWeight: '600' }}>
                      {t('made.howShort')}
                    </AppText>
                  </Pressable>
                </View>
                {derived?.value != null && baseline !== null ? (
                  <UsualBar
                    value={display.value(derived.value)}
                    usual={display.band(baseline)}
                    limits={{ low: display.text(baseline.low), high: display.text(baseline.high) }}
                    accessibilityLabel={usualSentence(t, rangeStatus(derived.value, baseline) ?? 'within', { low: display.text(baseline.low), high: display.text(baseline.high) })}
                    testID="metric-usual"
                  />
                ) : null}
                {temp && valueText !== null ? (
                  <AppText variant="label" soft testID="metric-absolute">
                    {t('metricScreen.measuredTemp', { value: display.withUnit(valueText) })}
                  </AppText>
                ) : null}
                {chip ? (
                  <AppText variant="name" testID="chip-status">
                    {chip.label}
                  </AppText>
                ) : null}
              </>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm }}>
                {rangeMean === null ? (
                  <MissingHero target={target} text={t('vital.range.noneShort')} />
                ) : (
                  <Num size={64} unit={display.unit} unitSize={28} unitColor={colors.textMuted} testID="metric-value">
                    {display.text(rangeMean)}
                  </Num>
                )}
                {rangeDelta !== null ? (
                  <View style={{ paddingBottom: 6 }}>
                    <Chip
                      testID="chip-change"
                      tone="neutral"
                      label={t('vital.range.vs', {
                        arrow: rangeDelta > 0 ? '↑' : rangeDelta < 0 ? '↓' : '=',
                        value: display.withUnit(formatNumber(Math.abs(rangeDelta), spec.decimals, language)),
                        label: rangeLabel(previous, range, language),
                      })}
                    />
                  </View>
                ) : null}
              </View>
            )}
          </View>
        </View>
      }>
      {range === 'day' ? (
        <>
          <NightCurveCard
            title={t(metric === 'rhr' ? 'vital.curve.titleHeart' : 'vital.curve.title')}
            data={curveData}
            band={curveBand}
            stages={curve.stages}
            span={span}
            reason={curveReason}
            note={calcNote}
            formatTick={(v) => formatNumber(v, spec.decimals, language)}
            emptyLabel={t('vital.curve.loading')}
            minSpan={display.minSpan}
            clamp={metric === 'spo2' ? SPO2_CLAMP : undefined}
          />
          <BaselineCard baseline={baseline} pct={pct} display={display} temp={temp} index={index} />
        </>
      ) : (
        <RangeBody nights={nights} days={days} spec={spec} window={window} range={range} display={display} total={total} />
      )}
      {metric === 'hrv' && index >= 0 ? <HrvTrendCard days={days} index={index} testID="card-hrv-trend" /> : null}
      {metric === 'spo2' && index >= 0 ? <Spo2WeekCard days={days} index={index} testID="card-spo2-week" /> : null}

      <ListGroup title={t('vital.also.title')}>
        <ListRow testID="vital-also-today" icon={tile(colors, 'home')} title={t('tabs.today')} subtitle={t('vital.also.todaySub')} href="/" />
        <ListRow testID="vital-also-readiness" icon={tile(colors, 'heart')} title={termName('readiness', t)} subtitle={alsoReadiness(t, language, metric, day)} href={withDay('/readiness', pastDay)} />
        <ListRow testID="vital-also-sleep" icon={tile(colors, 'moon')} title={t('tabs.sleep')} subtitle={t('vital.also.sleepSub', { day: dayLabel })} href={withDay('/sleep', pastDay)} />
      </ListGroup>

      <Card style={{ gap: spacing.md }}>
        <AppText variant="cardTitle">{t('metricDetail.whatItMeans')}</AppText>
        <AppText variant="body" soft>
          {t(spec.meaning)}
        </AppText>
      </Card>

      <LevelNote level={spec.level} text={t(spec.method)} target={made} title={t('made.row.one')} testID="metric-level" />
    </Page>
  );
}
