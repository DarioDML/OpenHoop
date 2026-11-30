import { router, type Href } from 'expo-router';
import { useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useAppData } from '@/data/context';
import { MIN_BASELINE_NIGHTS, mean, type Baseline, type MetricKey } from '@/data/derived';
import { buildingProgress, remaining } from '@/data/progress';
import { TERMS, termName } from '@/data/terms';
import type { Language, Units } from '@/data/types';
import { useViewRange, type ViewRangeOptions } from '@/data/ViewRangeProvider';
import { RANGE_KEYS, rangeWindow, type RangeKey } from '@/data/viewRange';
import { heartRateIn, nightsIn, vitalWindowRow, type VitalWindowRow } from '@/data/vitalWindow';
import { useT, type TFunction } from '@/i18n/useT';
import { formatNumber, todayIso } from '@/lib/format';
import { formatTemperatureDelta, temperatureIn, temperatureRangeIn, unitText, useUnits } from '@/lib/units';
import { HeaderButton } from '@/ui/AppHeader';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { METRIC_SLUGS, METRIC_SPECS, VITAL_OF_METRIC, vitalRoute, type MetricSlug } from '@/ui/daily/metrics';
import { withDay } from '@/ui/daily/useDayParam';
import { useExplain, useMissing, type ExplainTarget } from '@/ui/explain/ExplainProvider';
import { MetricName } from '@/ui/explain/MetricName';
import { ProgressDots } from '@/ui/explain/ProgressDots';
import { missingStatus } from '@/ui/explain/whyText';
import { HealthPage } from '@/ui/health/HealthPage';
import { hubTileText, type HubInput, type HubTileId, type HubTileText } from '@/ui/health/hubTiles';
import { useLiveHeartRate } from '@/ui/health/useLiveHeartRate';
import { Icon, type IconName } from '@/ui/Icon';
import { ListGroup, ListRow, type IconTileStyle } from '@/ui/ListGroup';
import { MissingValue } from '@/ui/MetricTile';
import { RangeBar } from '@/ui/range/RangeBar';
import { useRangeParam } from '@/ui/range/useRangeParam';
import { Sparkline } from '@/ui/Sparkline';
import { radius, spacing, useTheme, type ColorTokens } from '@/ui/theme';

const HEALTH_RANGES: ViewRangeOptions = { ranges: RANGE_KEYS, defaultRange: 'month' };

const VITAL_TONE: Readonly<Record<MetricSlug, { icon: IconName; tone: (c: ColorTokens) => { fg: string; bg: string } }>> = {
  hrv: { icon: 'pulse', tone: (c) => ({ fg: c.positive, bg: c.positiveSoft }) },
  rhr: { icon: 'heart', tone: (c) => ({ fg: c.pink, bg: c.pinkSoft }) },
  resp: { icon: 'lungs', tone: (c) => ({ fg: c.info, bg: c.infoSoft }) },
  spo2: { icon: 'drop', tone: (c) => ({ fg: c.info, bg: c.infoSoft }) },
  temp: { icon: 'thermometer', tone: (c) => ({ fg: c.warning, bg: c.warningSoft }) },
};

function iconTile(colors: ColorTokens, icon: IconName, tone: (c: ColorTokens) => { fg: string; bg: string }): IconTileStyle {
  const { fg, bg } = tone(colors);
  return { icon, color: fg, background: bg };
}

function joinTile(text: HubTileText): string {
  return [text.value ?? text.missing, text.caption].filter((part): part is string => part !== undefined && part !== '').join(' · ');
}

interface Shown {
  value: (v: number) => string;
  band: (b: Baseline) => Baseline;
  unit: string;
}

function shownFor(metric: MetricSlug, units: Units, language: Language, t: TFunction): Shown {
  const spec = METRIC_SPECS[metric];
  const unit = unitText(spec.unit, units, t);
  const temp = metric === 'temp';
  const number = (v: number): string => formatNumber(temp ? temperatureIn(v, units) : v, spec.decimals, language);
  return { value: (v) => (unit === '%' ? `${number(v)}%` : `${number(v)} ${unit}`), band: (b) => (temp ? temperatureRangeIn(b, units) : b), unit };
}

function vitalSubtitle(t: TFunction, language: Language, units: Units, metric: MetricSlug, row: VitalWindowRow, range: RangeKey, change: number | null): string | null {
  if (row.value === null) return null;
  const shown = shownFor(metric, units, language, t);
  const decimals = METRIC_SPECS[metric].decimals;
  const value = shown.value(row.value);
  const day = range === 'day';
  const band = row.baseline === null ? null : shown.band(row.baseline);
  const text =
    band === null
      ? t(day ? 'healthTab.dayNoRange' : 'healthTab.avgNoRange', { value })
      : t(day ? 'healthTab.day' : 'healthTab.avg', { value, low: formatNumber(band.low, decimals, language), high: formatNumber(band.high, decimals, language) });
  if (metric !== 'temp' || change === null) return text;
  const delta = formatTemperatureDelta(change, units, language);
  return t('healthTab.withChange', { text, name: termName('skinTempChange', t, true), change: `${delta.value} ${delta.unit}` });
}

interface VitalRowProps {
  metric: MetricSlug;
  row: VitalWindowRow;
  subtitle: string | null;
  target: ExplainTarget;
  href: Href;
  series: Array<number | null>;
}

function VitalRow({ metric, row, subtitle, target, href, series }: VitalRowProps): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const missing = useMissing(target);
  const look = VITAL_TONE[metric];
  const { fg, bg } = look.tone(colors);
  const slug = VITAL_OF_METRIC[metric];
  const testID = `health-vital-${slug}`;
  const name = termName(METRIC_SPECS[metric].term, t);
  const points = series.filter((v) => v !== null).length;
  const hint = TERMS[METRIC_SPECS[metric].term].hint;
  const shown = row.value === null || subtitle === null ? null : subtitle;
  const status = missing === null ? t('why.noNumber') : missingStatus(t, language, missing, 'row');
  const open = (): void => router.push(href);
  return (
    <Pressable accessible={false} onPress={open} testID={testID} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}. ${shown ?? status}`}
        onPress={open}
        testID={`${testID}-open`}
        style={({ pressed }) => [StyleSheet.absoluteFill, { borderRadius: radius.sm, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' }]}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 68, paddingVertical: spacing.sm }}>
        <View style={{ width: 36, height: 36, borderRadius: radius.sm, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={look.icon} color={fg} size={18} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <MetricName target={target} label={name} variant="bodyStrong" muted={false} testID={`${testID}-name`} />
          {shown === null ? (
            <MissingValue target={target} testID={testID} />
          ) : (
            <AppText variant="label" muted numeric accessible={false} importantForAccessibility="no" testID={`${testID}-sub`}>
              {shown}
            </AppText>
          )}
          {hint === null ? null : (
            <AppText variant="caption" muted testID={`${testID}-hint`}>
              {t(hint)}
            </AppText>
          )}
        </View>
        {points >= 2 ? <Sparkline data={series} color={fg} width={64} height={24} accessibilityLabel={t('healthTab.trend', { name })} testID={`${testID}-spark`} /> : null}
        <Icon name="chevronRight" color={colors.textMuted} size={18} />
      </View>
    </Pressable>
  );
}

function Calibrating({ left }: { left: { count: number; progress: NonNullable<ReturnType<typeof buildingProgress>> } }) {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <Card testID="health-vitals-calibrating" style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View style={{ width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="target" size={20} color={colors.pink} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyStrong">{t('health.vitals.calibratingTitle')}</AppText>
          <AppText variant="label" muted testID="health-vitals-nights-left">
            {t('healthTab.calibrating', { count: MIN_BASELINE_NIGHTS, left: left.count })}
          </AppText>
        </View>
      </View>
      <ProgressDots progress={left.progress} />
    </Card>
  );
}

export default function HealthScreen() {
  const { t, language } = useT();
  const { colors } = useTheme();
  const explain = useExplain();
  const units = useUnits();
  const { days, device, profile, userData, labResults, bodyMeasurements, cycle, ecgRecordings, observedMaxHr, sync } = useAppData();
  const view = useViewRange(HEALTH_RANGES);
  const range = useRangeParam(view.range, view.setRange);
  const { day, isLatest } = view;
  const window = range === view.range ? view.window : rangeWindow(day, range);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async (): Promise<void> => {
    setRefreshing(true);
    await sync().catch(() => undefined);
    setRefreshing(false);
  };
  const live = useLiveHeartRate();
  const pastDay = isLatest ? null : day;
  const isMg = device.model === 'MG';
  const input: HubInput = {
    days,
    profile,
    userData,
    labResults,
    bodyMeasurements,
    cycle,
    ecgRecordings,
    model: device.model,
    units,
    today: todayIso(new Date(Date.now())),
    observedMaxHr: observedMaxHr?.bpm ?? null,
    viewedDay: pastDay,
  };
  const tileText = (id: HubTileId): string => joinTile(hubTileText(id, input, { t, language }));

  const rows = METRIC_SLUGS.map((metric) => ({ metric, row: vitalWindowRow(days, window, range, METRIC_SPECS[metric].key) }));
  const judged = rows.filter((r) => r.row.status !== null).length;
  const within = rows.filter((r) => r.row.status === 'within').length;
  const anchor = rows.reduce((best, r) => Math.max(best, r.row.lastIndex), -1);
  const progress = anchor >= 0 ? buildingProgress('normalRange', days, anchor) : null;
  const changeKey: MetricKey = 'skinTempDeviation';
  const change = mean(nightsIn(days, window, changeKey).map((n) => n.value));
  const vitalsTitle = judged > 0 ? t('healthTab.vitalsCount', { title: t('health.vitals.title'), within, judged }) : t('health.vitals.title');

  const hr = heartRateIn(days, window);
  const hrSummary = hr === null ? t('health.hr.noData') : t('health.hr.summary', { min: formatNumber(hr.min, 0, language), avg: formatNumber(hr.avg, 0, language), max: formatNumber(hr.max, 0, language) });
  const hrLine = live.active && live.current !== null ? t('healthTab.live', { bpm: Math.round(live.current), summary: hrSummary }) : hrSummary;

  const heartTile = iconTile(colors, 'heart', (c) => ({ fg: c.pink, bg: c.pinkSoft }));
  const pinkTile = (icon: IconName): IconTileStyle => iconTile(colors, icon, (c) => ({ fg: c.pink, bg: c.pinkSoft }));
  const plainTile = (icon: IconName): IconTileStyle => ({ icon, color: colors.textSoft, background: colors.surfaceAlt });
  const infoTile = (icon: IconName): IconTileStyle => iconTile(colors, icon, (c) => ({ fg: c.info, bg: c.infoSoft }));
  const greenTile = (icon: IconName): IconTileStyle => iconTile(colors, icon, (c) => ({ fg: c.positive, bg: c.positiveSoft }));
  const ecgSubtitle = isMg || ecgRecordings.length > 0 ? tileText('ecg') : t('health.hub.tile.ecgNeedsMg');

  return (
    <HealthPage
      title={t('tabs.health')}
      back={false}
      withTabBar
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
      testID="health-hub"
      right={<HeaderButton icon="file" label={t('health.hub.report')} onPress={() => router.push('/health/report')} testID="health-report-button" />}
      hero={
        <View style={{ gap: spacing.md }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('healthTab.find')}
            onPress={() => router.push('/find')}
            testID="health-find"
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.md,
              minHeight: 52,
              paddingHorizontal: spacing.lg,
              borderRadius: radius.pill,
              borderWidth: 1,
              borderColor: colors.borderStrong,
              backgroundColor: colors.surface,
              opacity: pressed ? 0.85 : 1,
            })}>
            <Icon name="search" color={colors.textMuted} size={20} />
            <AppText variant="lead" muted style={{ flex: 1 }} numberOfLines={1}>
              {t('healthTab.find')}
            </AppText>
          </Pressable>
          <RangeBar {...HEALTH_RANGES} />
        </View>
      }>
      <View style={{ gap: spacing.sm }}>
        <View style={{ marginTop: spacing.sm }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${vitalsTitle}. ${t('explain.whatIs', { name: termName('normalRange', t) })}`}
            onPress={() => explain.about({ term: 'normalRange', index: anchor, shown: null })}
            testID="health-vitals-title"
            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <AppText variant="capLarge" muted style={{ flexShrink: 1 }}>
              {vitalsTitle}
            </AppText>
            <Icon name="info" color={colors.textMuted} size={14} />
          </Pressable>
          {judged > within ? (
            <AppText variant="label" color={colors.warning} testID="health-vitals-outside">
              {t('health.vitals.someOutside', { count: judged - within })}
            </AppText>
          ) : null}
        </View>
        {progress !== null ? <Calibrating left={{ count: remaining(progress), progress }} /> : null}
        <ListGroup>
          {rows.map(({ metric, row }) => {
            const spec = METRIC_SPECS[metric];
            const shown = shownFor(metric, units, language, t);
            const index = row.lastIndex;
            const derived = index >= 0 && days[index] !== undefined ? spec.pick(days[index]) : null;
            const target: ExplainTarget = { term: spec.term, index, shown: { value: row.value === null ? null : shown.value(row.value), unit: shown.unit, reason: derived?.reason ?? 'no-data' } };
            const series = row.series.map((v) => (v === null ? null : metric === 'temp' ? temperatureIn(v, units) : v));
            return (
              <VitalRow
                key={metric}
                metric={metric}
                row={row}
                subtitle={vitalSubtitle(t, language, units, metric, row, range, metric === 'temp' ? change : null)}
                target={target}
                href={withDay(vitalRoute(metric), pastDay)}
                series={series}
              />
            );
          })}
        </ListGroup>
        <AppText variant="caption" muted testID="health-vitals-footnote">
          {t('health.vitals.footnote')}
        </AppText>
      </View>

      <ListGroup title={t('healthTab.heart')}>
        <ListRow testID="health-row-heart-rate" title={termName('heartRate', t)} subtitle={hrLine} icon={heartTile} href={withDay('/health/heart-rate', pastDay)} />
        <ListRow
          testID="health-row-ecg"
          title={t('health.ecg.title')}
          subtitle={ecgSubtitle}
          icon={isMg ? pinkTile('pulse') : plainTile('pulse')}
          chip={<Chip label={isMg ? t('health.mg.short') : t('healthTab.mgOnly')} tone="pink" small testID="health-row-ecg-chip" />}
          href="/health/ecg"
        />
        <ListRow
          testID="health-row-blood-pressure"
          title={t('health.hub.bloodPressure')}
          subtitle={t('healthTab.bloodPressureSub')}
          icon={pinkTile('drop')}
          chip={<Chip label={t('healthTab.cuffLog')} tone="neutral" small testID="health-row-blood-pressure-chip" />}
          href="/health/blood-pressure"
        />
        <ListRow
          testID="health-row-rhythm"
          title={t('health.irregularRhythm.title')}
          subtitle={t('healthTab.rhythmSub')}
          icon={plainTile('pulse')}
          chip={<Chip label={t('health.hub.notAvailable')} tone="neutral" small testID="health-row-rhythm-chip" />}
          href="/health/irregular-rhythm"
        />
      </ListGroup>

      <ListGroup title={t('healthTab.stress')}>
        <ListRow testID="health-row-stress" title={termName('stress', t)} subtitle={tileText('stress')} icon={infoTile('pulse')} href={withDay('/health/stress', pastDay)} />
        <ListRow testID="health-row-breathing" title={t('healthTab.breathing')} subtitle={t('health.hub.breathingHint')} icon={infoTile('wind')} href="/health/breathing" />
      </ListGroup>

      <ListGroup title={t('healthTab.fitness')}>
        <ListRow testID="health-row-vo2max" title={termName('vo2max', t)} subtitle={tileText('vo2max')} icon={greenTile('lungs')} href="/health/vo2max" />
        <ListRow testID="health-row-body-age" title={t('healthTab.bodyAge')} subtitle={tileText('bodyAge')} icon={greenTile('heart')} href="/health/body-age" />
      </ListGroup>

      <ListGroup title={t('healthTab.body')}>
        <ListRow testID="health-row-body" title={t('healthTab.bodyRow')} subtitle={tileText('body')} icon={plainTile('scale')} href="/health/body-composition" />
        <ListRow testID="health-row-labs" title={t('health.hub.tile.labs')} subtitle={tileText('labs')} icon={greenTile('flask')} href="/health/labs" />
        <ListRow testID="health-row-cycle" title={t('health.hub.cycle')} subtitle={tileText('cycle')} icon={pinkTile('calendar')} href="/health/cycle" />
      </ListGroup>

      <ListGroup>
        <ListRow testID="health-row-report" title={t('health.hub.report')} subtitle={t('health.hub.reportHint')} icon={plainTile('file')} href="/health/report" />
      </ListGroup>
    </HealthPage>
  );
}
