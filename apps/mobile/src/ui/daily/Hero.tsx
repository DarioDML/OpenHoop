import type { DayRecord } from '@openhoop/core';
import type { Href } from 'expo-router';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { metricValue, shownLoad, visibleReadiness } from '@/data/derived';
import { aimAt } from '@/data/loadDerived';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { buildingProgress, remaining } from '@/data/progress';
import { termName, type TermId } from '@/data/terms';
import type { HomeHero } from '@/data/userData';
import type { Language } from '@/data/types';
import { useT, type TFunction } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { displayLoadRange, formatLoad, LOAD_DISPLAY_MAX, toDisplayLoadOrNull } from '@/lib/loadDisplay';
import { openTab } from '@/lib/openTab';
import { AppText } from '@/ui/AppText';
import { Num } from '@/ui/Num';
import { heroRingSize, useLayout } from '@/ui/layout';
import { useExplain, useMissing, type ExplainTarget } from '@/ui/explain/ExplainProvider';
import { missingStatus } from '@/ui/explain/whyText';
import { useGuideTarget } from '@/ui/guide/GuideProvider';
import type { TourTargetId } from '@/ui/guide/tours';
import { HiddenMark, useHidden } from '@/ui/HiddenMark';
import { Ring } from '@/ui/Ring';
import type { BuildingRing } from '@/ui/ScoreRing';
import { readinessBand, readinessColor, spacing, useTheme } from '@/ui/theme';
import { pastDayOf, withDay } from '@/ui/daily/useDayParam';

interface RingProps {
  label: string;
  value: number | null;
  max: number;
  color: string;
  decimals?: number;
  percent?: boolean;
  tick?: number | null;
  target?: { low: number; high: number } | null;
  explain: ExplainTarget;
  building?: BuildingRing | null;
  caption?: string | null;
  captionColor?: string;
  a11yLabel?: string;
  href: Href;
  size?: number;
  hidden?: boolean;
  testID: string;
}

function strokeOf(size: number): number {
  return size > 120 ? 10 : 7;
}

/** The Today tour points at the rings and the compact numbers by these names. */
const HERO_TARGET: Readonly<Record<string, TourTargetId>> = {
  'ring-sleep': 'today.sleep',
  'ring-readiness': 'today.readiness',
  'ring-load': 'today.load',
  'stat-sleep': 'today.sleep',
  'stat-load': 'today.load',
};

export function HeroRing({
  label,
  value,
  max,
  color,
  decimals = 0,
  percent = false,
  tick = null,
  target = null,
  explain,
  building = null,
  caption = null,
  captionColor,
  a11yLabel,
  href,
  size = 104,
  hidden = false,
  testID,
}: RingProps) {
  const { colors } = useTheme();
  const { t, language } = useT();
  const { why } = useExplain();
  const missing = useMissing(explain);
  const text = value === null ? null : formatNumber(value, decimals, language);
  const status = missing === null ? t('why.noNumber') : missingStatus(t, language, missing, 'row');
  const explainable = !hidden && (building !== null || value === null);
  const nightsLeftLabel = building === null ? null : building.left === 1 ? t('readiness.nightsLeftA11yOne') : t('readiness.nightsLeftA11y', { count: building.left });
  const accessibilityLabel = hidden
    ? t('stealth.hiddenA11y', { label })
    : (nightsLeftLabel ?? (text === null ? `${label}: ${status}` : (a11yLabel ?? `${label}: ${text}${percent ? '%' : ''}`)));
  const stroke = strokeOf(size);
  const guideRef = useGuideTarget(testID === undefined ? null : (HERO_TARGET[testID] ?? null));
  return (
    <View style={{ alignItems: 'center', gap: 10, flex: 1 }}>
      <Pressable
        ref={guideRef}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={() => (explainable ? why(explain) : openTab(href))}
        style={{ alignItems: 'center', minHeight: 44, minWidth: 44 }}>
        <Ring
          size={size}
          strokeWidth={stroke}
          fraction={hidden || value === null ? null : value / max}
          dashed={hidden}
          color={building === null ? color : colors.pink}
          segments={hidden || building === null ? null : { count: building.need, filled: building.have }}
          target={hidden || target === null ? null : { from: target.low / max, to: target.high / max, testID: `${testID}-target` }}
          tickFraction={hidden || tick === null ? null : tick / max}>
          {hidden ? (
            <HiddenMark testID={`${testID}-hidden`} />
          ) : building !== null ? (
            <View style={{ alignItems: 'center', gap: 2 }}>
              <Num size={Math.round(size * 0.38)} color={colors.pink} maxFontSizeMultiplier={1}>
                {formatNumber(building.left, 0, language)}
              </Num>
              <AppText
                variant="ringCaption"
                color={colors.pink}
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{ fontSize: 9, lineHeight: 11, maxWidth: size * 0.62, textAlign: 'center' }}>
                {building.left === 1 ? t('readiness.nightsLeftOne') : t('readiness.nightsLeft')}
              </AppText>
            </View>
          ) : text !== null ? (
            <View style={{ alignItems: 'center', gap: 2 }}>
              <Num
                size={Math.round(size * 0.38)}
                color={color}
                unit={percent ? '%' : undefined}
                unitSize={Math.round(size * 0.17)}
                maxFontSizeMultiplier={1}
                adjustsFontSizeToFit
                style={{ maxWidth: size - stroke * 2 - 8 }}>
                {text}
              </Num>
              {caption ? (
                <AppText
                  variant="ringCaption"
                  color={captionColor ?? color}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{ fontSize: 9, lineHeight: 11, letterSpacing: 0.6, maxWidth: size * 0.62, textAlign: 'center' }}>
                  {caption}
                </AppText>
              ) : null}
            </View>
          ) : (
            <AppText
              variant="caption"
              muted
              numberOfLines={3}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              maxFontSizeMultiplier={1.2}
              style={{ textAlign: 'center', paddingHorizontal: Math.round(size * 0.12) }}>
              {status}
            </AppText>
          )}
        </Ring>
      </Pressable>
      <Pressable
        testID={`${testID}-label`}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => openTab(href)}
        style={{ alignSelf: 'stretch', minHeight: 44, justifyContent: 'center' }}>
        <AppText
          variant="ringLabel"
          color={colors.textMuted}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={{ letterSpacing: size < 100 ? 0.8 : 1.4, textAlign: 'center' }}>
          {label} ›
        </AppText>
      </Pressable>
    </View>
  );
}

type ShownLoad = ReturnType<typeof shownLoad>;

interface HeroProps {
  days: readonly DayRecord[];
  index: number;
  variant: HomeHero;
  footnote?: string;
}

function Footnote({ text, tick }: { text: string | undefined; tick: boolean }) {
  const { colors } = useTheme();
  const { t } = useT();
  if (!tick && text === undefined) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
      {tick ? <View style={{ width: 10, height: 2, backgroundColor: colors.text, borderRadius: 1 }} /> : null}
      <AppText variant="caption" muted style={{ textAlign: 'center', flexShrink: 1 }}>
        {tick ? t('home.tickYesterday') : null}
        {tick && text !== undefined ? ' · ' : null}
        {text === undefined ? null : (
          <AppText variant="caption" muted testID="synced-line">
            {text}
          </AppText>
        )}
      </AppText>
    </View>
  );
}

interface CompactStatProps {
  label: string;
  value: string | null;
  unit: string;
  href: Href;
  explain: ExplainTarget;
  caption?: string | null;
  hidden?: boolean;
  testID: string;
}

function CompactStat({ label, value, unit, href, explain, caption = null, hidden = false, testID }: CompactStatProps) {
  const { t, language } = useT();
  const { why } = useExplain();
  const missing = useMissing(explain);
  const guideRef = useGuideTarget(HERO_TARGET[testID] ?? null);
  return (
    <Pressable
      ref={guideRef}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={hidden ? t('stealth.hiddenA11y', { label }) : label}
      onPress={() => (!hidden && value === null ? why(explain) : openTab(href))}
      style={{ gap: 2, minHeight: 44, justifyContent: 'center' }}>
      <AppText variant="ringCaption" muted>
        {label}
      </AppText>
      {hidden ? (
        <HiddenMark size="inline" testID={`${testID}-hidden`} />
      ) : value === null ? (
        <AppText variant="label" muted>
          {missing === null ? t('why.noNumber') : missingStatus(t, language, missing, 'row')}
        </AppText>
      ) : (
        <Num size={30} unit={unit} unitSize={14}>
          {value}
        </Num>
      )}
      {hidden || value === null || caption === null ? null : (
        <AppText variant="ringCaption" muted>
          {caption}
        </AppText>
      )}
    </Pressable>
  );
}

function useHeroValues(days: readonly DayRecord[], index: number) {
  const { colors } = useTheme();
  const { t, language } = useT();
  const { userData, cycle } = useAppData();
  const hides = useHidden();
  const day = days[index];
  const aim = loadTargetsHidden(userData.pregnancyPrefs, cycle) ? null : aimAt(days, index, userData);
  const yesterday = index > 0 ? days[index - 1] : undefined;
  const visible = day ? visibleReadiness(day) : null;
  const readiness = visible?.value ?? null;
  const band = readinessBand(readiness);
  const progress = index === days.length - 1 ? buildingProgress('readiness', days, index) : null;
  const building: BuildingRing | null = progress === null ? null : { left: remaining(progress), have: progress.have, need: progress.need };
  const load = shownLoad(days, index);
  const format = (value: number | null, decimals: number): string | null => (value === null ? null : formatNumber(value, decimals, language));
  const target = (term: TermId, value: number | null, decimals: number, reason: string | null): ExplainTarget => ({
    term,
    index,
    shown: { value: format(value, decimals), unit: null, reason },
  });
  const loadTarget: ExplainTarget = { term: 'load', index, shown: { value: load.value === null ? null : formatLoad(load.value, language), unit: null, reason: load.reason } };
  return {
    day,
    hidden: { readiness: hides('readiness'), sleep: hides('sleepScore'), load: hides('load') },
    readiness,
    readinessTone: day?.readinessCalibrating ? colors.textMuted : readinessColor(colors, readiness),
    bandLabel: band ? t(`readiness.${band}`) : null,
    building,
    load,
    loadAim: aim === null ? null : displayLoadRange(aim.low, aim.high),
    readinessTarget: target('readiness', readiness, 0, visible?.reason ?? null),
    loadTarget,
    sleepTarget: target('sleepScore', day?.sleep.score.value ?? null, 0, day?.sleep.score.reason ?? null),
    hrvTarget: target('hrv', day?.hrv.value ?? null, 0, day?.hrv.reason ?? null),
    yesterdayReadiness: yesterday ? metricValue(yesterday, 'readiness') : null,
    yesterdayLoad: toDisplayLoadOrNull(yesterday ? metricValue(yesterday, 'load') : null),
    yesterdaySleep: yesterday ? metricValue(yesterday, 'sleepScore') : null,
  };
}

function loadA11y(t: TFunction, language: Language, load: ShownLoad, target: { low: number; high: number } | null): string | undefined {
  if (load.value === null) return undefined;
  const value = formatLoad(load.value, language);
  const max = LOAD_DISPLAY_MAX;
  if (load.soFar) return target === null ? t('load.soFarA11y', { value, max }) : t('load.soFarA11yTarget', { value, max, ...target });
  return target === null ? t('loadScreen.ring.a11y', { value, max }) : t('loadScreen.ring.a11yTarget', { value, max, ...target });
}

export function Hero({ days, index, variant, footnote }: HeroProps) {
  const { colors } = useTheme();
  const { t, language } = useT();
  const layout = useLayout();
  const ringSize = heroRingSize(layout);
  const compactRingSize = Math.min(148, Math.round((layout.width - layout.gutter * 2) * 0.45));
  const v = useHeroValues(days, index);
  if (!v.day) return null;
  const { day } = v;
  const pastDay = pastDayOf(days, index);

  if (variant === 'compact') {
    return (
      <View style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg }} testID="hero-compact">
          <HeroRing
            testID="ring-readiness"
            label={termName('readiness', t)}
            value={v.readiness}
            max={100}
            color={v.readinessTone}
            percent
            explain={v.readinessTarget}
            building={v.building}
            caption={v.bandLabel}
            href={withDay('/readiness', pastDay)}
            size={compactRingSize}
            hidden={v.hidden.readiness}
          />
          <View style={{ flex: 1, gap: spacing.md }}>
            <CompactStat
              label={termName('hrv', t)}
              value={day.hrv.value === null ? null : formatNumber(day.hrv.value, 0, language)}
              unit={t('unit.ms')}
              href={withDay('/health/vital/hrv', pastDay)}
              explain={v.hrvTarget}
              testID="stat-hrv"
            />
            <CompactStat
              label={termName('load', t)}
              value={v.load.value === null ? null : formatLoad(v.load.value, language)}
              unit=""
              href={withDay('/training', pastDay)}
              explain={v.loadTarget}
              caption={v.load.soFar ? t('load.soFar') : null}
              hidden={v.hidden.load}
              testID="stat-load"
            />
            <CompactStat
              label={termName('sleepScore', t)}
              value={day.sleep.score.value === null ? null : formatNumber(day.sleep.score.value, 0, language)}
              unit="%"
              href={withDay('/sleep', pastDay)}
              explain={v.sleepTarget}
              hidden={v.hidden.sleep}
              testID="stat-sleep"
            />
          </View>
        </View>
        <Footnote text={footnote} tick={false} />
      </View>
    );
  }

  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', gap: spacing.sm }} testID="hero-classic">
        <HeroRing
          testID="ring-sleep"
          label={termName('sleepScore', t)}
          value={day.sleep.score.value}
          max={100}
          color={colors.metric.sleep}
          percent
          tick={v.yesterdaySleep}
          explain={v.sleepTarget}
          href={withDay('/sleep', pastDay)}
          size={ringSize}
          hidden={v.hidden.sleep}
        />
        <HeroRing
          testID="ring-readiness"
          label={termName('readiness', t)}
          value={v.readiness}
          max={100}
          color={v.readinessTone}
          percent
          tick={v.yesterdayReadiness}
          explain={v.readinessTarget}
          building={v.building}
          caption={v.bandLabel}
          href={withDay('/readiness', pastDay)}
          size={ringSize}
          hidden={v.hidden.readiness}
        />
        <HeroRing
          testID="ring-load"
          label={termName('load', t)}
          value={toDisplayLoadOrNull(v.load.value)}
          max={LOAD_DISPLAY_MAX}
          color={colors.metric.loadBright}
          tick={v.yesterdayLoad}
          target={v.loadAim}
          explain={v.loadTarget}
          caption={v.load.soFar ? t('load.soFar') : t('load.ofMax', { max: LOAD_DISPLAY_MAX })}
          captionColor={colors.textMuted}
          a11yLabel={loadA11y(t, language, v.load, v.loadAim)}
          href={withDay('/training', pastDay)}
          size={ringSize}
          hidden={v.hidden.load}
        />
      </View>
      <Footnote text={footnote} tick={!(v.hidden.sleep && v.hidden.readiness && v.hidden.load)} />
    </View>
  );
}
