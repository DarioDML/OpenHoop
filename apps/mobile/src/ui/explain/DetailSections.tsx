import type { SleepStage } from '@openhoop/analytics';
import type { DayRecord, StageEpochRow } from '@openhoop/core';
import type { Href } from 'expo-router';
import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { dayEntries } from '@/data/activities';
import { useAppData } from '@/data/context';
import { formatHm, mainNightSpan } from '@/data/dailyDerived';
import { addDays } from '@/data/derived';
import { detailEpochsKey, type DetailContent, type DetailPart } from '@/data/detailSheet';
import { nightHeartRate } from '@/data/nightHeartRate';
import { SLEEP_STRESS_BUCKET_S, sleepStress, stageBlocks, wakeBouts, type EpochBlock } from '@/data/sleepDerived';
import { TERMS, type TermId } from '@/data/terms';
import type { HeartRatePoint } from '@/data/types';
import { countKey, type TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatClock } from '@/lib/format';
import { entryHref, entryTitle } from '@/ui/activity/entries';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Hypnogram } from '@/ui/Hypnogram';
import { stageColor } from '@/ui/StageSplit';
import { useTheme, spacing, type ColorTokens } from '@/ui/theme';
import { displayedZones } from '@/ui/ZoneBar';

const EPOCH_TERMS: readonly TermId[] = ['latency', 'disturbances', 'stages'];
export const LONG_WAKE_S = 5 * 60;
const LAST_7 = 7;
const CHART_H = 72;
const DOT = 10;
const DOT_PAD = 0.25;
const LONGEST_SHOWN = 3;
const MIN_SOURCE_S = 30;

interface Night {
  day: string;
  onset: number;
  offset: number;
}

type EpochMap = ReadonlyMap<string, readonly StageEpochRow[]>;
type ValueMap = ReadonlyMap<string, number | null>;
type SignalKind = 'epochs' | 'stress' | 'mean';

const NO_EPOCHS: EpochMap = new Map();
const NO_VALUES: ValueMap = new Map();

function signalKind(term: TermId): SignalKind | null {
  if (EPOCH_TERMS.includes(term)) return 'epochs';
  return term === 'sleepStress' ? 'stress' : term === 'sleepingHr' ? 'mean' : null;
}

export interface DetailSignals {
  epochs: EpochMap;
  sleepStress: ValueMap;
  nightMeanHr: ValueMap;
  loaded: boolean;
}

interface Loaded {
  key: string;
  kind: SignalKind | null;
  epochs: EpochMap;
  values: ValueMap;
}

/** The stage epochs, or the sleep heart rate, of the seven nights the sheet shows; only for terms that need them. */
export function useDetailSignals(term: TermId, days: readonly DayRecord[], index: number): DetailSignals {
  const { sleepStagesBetween, heartRateBetween } = useAppData();
  const [state, setState] = useState<Loaded | null>(null);
  const kind = signalKind(term);
  const nights = useMemo<Night[]>(() => {
    const end = days[index]?.day;
    if (end === undefined || kind === null) return [];
    const from = addDays(end, -6);
    return days
      .filter((d) => d.day >= from && d.day <= end && (kind !== 'epochs' || (d.sleep.stages?.totals ?? null) !== null))
      .flatMap((d) => {
        const span = mainNightSpan(d);
        return span === null ? [] : [{ day: detailEpochsKey(d), onset: span.onset, offset: span.offset }];
      });
  }, [kind, days, index]);
  const key = `${kind}|${nights.map((n) => `${n.onset}:${n.offset}`).join('|')}`;

  useEffect(() => {
    if (nights.length === 0) return;
    let cancelled = false;
    const load = async (): Promise<Loaded> => {
      if (kind !== 'epochs') {
        const points = await Promise.all(nights.map((n) => heartRateBetween(n.onset, n.offset + 1, SLEEP_STRESS_BUCKET_S)));
        const valueOf = (night: readonly HeartRatePoint[]): number | null => (kind === 'stress' ? (sleepStress(night)?.pct ?? null) : nightHeartRate(night, null).average);
        return { key, kind, epochs: NO_EPOCHS, values: new Map(nights.map((n, i) => [n.day, valueOf(points[i] ?? [])])) };
      }
      const rows = await Promise.all(nights.map((n) => sleepStagesBetween(n.onset, n.offset + 1)));
      return { key, kind, epochs: new Map(nights.map((n, i) => [n.day, rows[i] ?? []])), values: NO_VALUES };
    };
    load().then(
      (next) => {
        if (!cancelled) setState(next);
      },
      () => {
        if (!cancelled) setState({ key, kind, epochs: NO_EPOCHS, values: NO_VALUES });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [sleepStagesBetween, heartRateBetween, nights, key, kind]);

  const current = state !== null && state.key === key ? state : null;
  const values = current?.values ?? NO_VALUES;
  return {
    epochs: current?.epochs ?? NO_EPOCHS,
    sleepStress: current?.kind === 'stress' ? values : NO_VALUES,
    nightMeanHr: current?.kind === 'mean' ? values : NO_VALUES,
    loaded: nights.length === 0 || current !== null,
  };
}

export function SectionCard({ title, testID, children }: { title: string; testID: string; children: ReactNode }): ReactElement {
  return (
    <Card style={{ gap: 10, padding: 14 }} testID={testID}>
      <AppText variant="capSmall" muted accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </Card>
  );
}

interface NightSectionProps {
  day: DayRecord;
  epochs: readonly StageEpochRow[];
  loaded: boolean;
}

export function StageTiming({ day, stage, epochs, loaded }: NightSectionProps & { stage: SleepStage }): ReactElement {
  const { t } = useT();
  const night = mainNightSpan(day);
  const blocks = stageBlocks(epochs, stage);
  const longest = [...blocks]
    .sort((a, b) => b.end - b.start - (a.end - a.start))
    .slice(0, LONGEST_SHOWN)
    .sort((a, b) => a.start - b.start);
  const span = (block: EpochBlock): string => `${formatClock(block.start, day.tzOffsetS)}–${formatClock(block.end, day.tzOffsetS)}`;
  return (
    <SectionCard title={t('detail.when')} testID="detail-stage-timing">
      {night !== null && epochs.length > 0 ? (
        <>
          <Hypnogram epochs={epochs} from={night.onset} to={night.offset + 1} tzOffsetS={day.tzOffsetS} highlight={stage} testID="detail-hypnogram" />
          <AppText variant="label" soft numeric testID="detail-stage-blocks">
            {blocks.length === 0
              ? t('detail.blocks.none')
              : t('detail.blocks.longest', {
                  blocks: t(countKey(blocks.length, 'detail.blocks.one', 'detail.blocks.other'), { count: blocks.length }),
                  times: longest.map(span).join(', '),
                })}
          </AppText>
        </>
      ) : (
        <AppText variant="body" muted testID="detail-stage-none">
          {t(loaded ? 'detail.stageNone' : 'sleepHome.loading')}
        </AppText>
      )}
    </SectionCard>
  );
}

export function WakeTimes({ day, epochs, loaded }: NightSectionProps): ReactElement {
  const { t } = useT();
  const bouts = wakeBouts(epochs);
  const reason: TranslationKey | null = epochs.length === 0 ? (loaded ? 'detail.stageNone' : 'sleepHome.loading') : bouts.length === 0 ? 'detail.wakeNone' : null;
  return (
    <SectionCard title={t('detail.wakeWhen')} testID="detail-wake-section">
      {reason !== null ? (
        <AppText variant="body" muted testID="detail-wake-reason">
          {t(reason)}
        </AppText>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }} testID="detail-wake-times">
          {bouts.map((bout, i) => {
            const time = formatClock(bout.start, day.tzOffsetS);
            const length = bout.end - bout.start;
            return <Chip key={bout.start} label={length >= LONG_WAKE_S ? t('detail.wakeLong', { time, minutes: Math.round(length / 60) }) : time} testID={`detail-wake-${i}`} />;
          })}
        </View>
      )}
    </SectionCard>
  );
}

export function ZoneSources({ day, zone, onOpen }: { day: DayRecord; zone: number; onOpen: (href: Href) => void }): ReactElement {
  const { t } = useT();
  const { days, activities } = useAppData();
  const total = displayedZones(day.zoneSeconds)[zone] ?? 0;
  const rows = dayEntries(days, day, activities)
    .map((entry) => {
      const workoutIndex = entry.id === null ? day.workouts.findIndex((w) => w.start === entry.detectedStart) : null;
      return {
        key: entry.key,
        label: `${entryTitle(t, entry)} ${formatClock(entry.start, day.tzOffsetS)}`,
        seconds: displayedZones(entry.metrics.zoneSeconds)[zone] ?? 0,
        href: entryHref(entry, day.day, workoutIndex),
      };
    })
    .filter((row) => row.seconds >= MIN_SOURCE_S);
  const outside = total - rows.reduce((sum, row) => sum + row.seconds, 0);
  return (
    <SectionCard title={t('detail.sources')} testID="detail-zone-sources">
      {rows.length === 0 && outside < MIN_SOURCE_S ? (
        <AppText variant="body" muted testID="detail-zone-none">
          {t('detail.sourcesNone')}
        </AppText>
      ) : null}
      {rows.map((row, i) => (
        <Pressable
          key={row.key}
          accessibilityRole="link"
          accessibilityLabel={`${row.label}, ${formatHm(row.seconds)}`}
          onPress={() => onOpen(row.href)}
          testID={`detail-zone-source-${i}`}
          style={({ pressed }) => ({ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md, minHeight: 44, opacity: pressed ? 0.7 : 1 })}>
          <AppText variant="body" style={{ flexShrink: 1 }}>
            {`${row.label} ›`}
          </AppText>
          <AppText variant="bodyStrong" numeric>
            {formatHm(row.seconds)}
          </AppText>
        </Pressable>
      ))}
      {outside > -MIN_SOURCE_S ? null : (
        <AppText variant="caption" muted testID="detail-zone-overlap">
          {t('detail.overlap')}
        </AppText>
      )}
      {outside < MIN_SOURCE_S ? null : (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md, minHeight: 32 }} testID="detail-zone-outside">
          <AppText variant="body" style={{ flexShrink: 1 }}>
            {t('detail.outside')}
          </AppText>
          <AppText variant="bodyStrong" numeric>
            {formatHm(outside)}
          </AppText>
        </View>
      )}
    </SectionCard>
  );
}

function seriesColor(colors: ColorTokens, term: TermId, part: DetailPart | undefined): string {
  if (part?.kind === 'stage') return stageColor(colors, part.stage);
  if (part?.kind === 'zone') return colors.zones[part.zone] ?? colors.metric.load;
  if (term === 'disturbances') return colors.stage.awake;
  const { category } = TERMS[term];
  return category === 'sleep' ? colors.metric.sleep : category === 'effort' ? colors.metric.load : colors.info;
}

interface Last7Props {
  content: DetailContent;
  windowDays?: number;
  term: TermId;
  part: DetailPart | undefined;
  name: string;
  noDays: boolean;
  loaded: boolean;
}

export function Last7Card({ content, windowDays = LAST_7, term, part, name, noDays, loaded }: Last7Props): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const kind = TERMS[term].window;
  const ownWindow = windowDays === LAST_7;
  const band = ownWindow ? content.band : undefined;
  const typical = ownWindow ? content.typical : undefined;
  const dots = content.chart === 'dots';
  const present = content.last7.map((p) => p.value).filter((v): v is number => v !== null);
  const extremes = band === undefined ? present : [...present, band.low, band.high];
  const pad = dots ? Math.max((Math.max(...extremes) - Math.min(...extremes)) * DOT_PAD, 1e-6) : 0;
  const top = dots ? Math.max(...extremes) + pad : Math.max(0, ...extremes);
  const bottom = dots ? Math.min(...extremes) - pad : Math.min(0, ...extremes);
  const span = top > bottom ? top - bottom : 1;
  const y = (v: number): number => ((top - v) / span) * CHART_H;
  const color = seriesColor(colors, term, part);
  const caption =
    typical === undefined
      ? t(`detail.last7.count.${kind}`, { count: present.length })
      : t(`detail.inside.${typical.kind}`, { inside: typical.inside, of: typical.of });
  const reason: TranslationKey = noDays ? `detail.last7.none.${kind}` : `detail.last7.empty.${kind}`;

  return (
    <SectionCard title={t(`detail.last7.${kind}`)} testID="detail-last7">
      {present.length === 0 ? (
        <AppText variant="body" muted testID="detail-last7-empty">
          {t(loaded ? reason : 'sleepHome.loading')}
        </AppText>
      ) : (
        <>
          <View accessible accessibilityRole="image" accessibilityLabel={`${t(`detail.last7.chart.${kind}`, { name })}. ${content.last7.map((p) => `${p.label} ${p.text ?? '–'}`).join(', ')}`} style={{ height: CHART_H }} testID="detail-last7-chart">
            {band === undefined ? null : (
              <View testID="detail-last7-band" style={{ position: 'absolute', left: 0, right: 0, top: y(band.high), height: Math.max(2, y(band.low) - y(band.high)), backgroundColor: colors.grid }} />
            )}
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              {content.last7.map((point, i) => {
                const opacity = i === content.last7.length - 1 ? 1 : 0.55;
                return (
                  <View key={point.day === '' ? i : point.day} style={{ flex: 1, height: CHART_H, alignItems: 'center' }}>
                    {point.value === null ? null : dots ? (
                      <View testID={`detail-last7-mark-${i}`} style={{ position: 'absolute', top: y(point.value) - DOT / 2, width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: color, opacity }} />
                    ) : (
                      <View
                        testID={`detail-last7-mark-${i}`}
                        style={{ position: 'absolute', left: 0, right: 0, top: Math.min(y(Math.max(point.value, 0)), CHART_H - 2), height: Math.max(2, Math.abs(y(point.value) - y(0))), borderRadius: 3, backgroundColor: color, opacity }}
                      />
                    )}
                  </View>
                );
              })}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.xs }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {content.last7.map((point, i) => (
              <AppText key={point.day === '' ? i : point.day} variant="caption" muted maxFontSizeMultiplier={1.1} style={{ flex: 1, textAlign: 'center' }}>
                {point.label}
              </AppText>
            ))}
          </View>
          <AppText variant="caption" muted testID="detail-last7-caption">
            {caption}
          </AppText>
          {windowDays > LAST_7 ? (
            <AppText variant="caption" muted testID="detail-last7-window">
              {t('detail.last7.window')}
            </AppText>
          ) : null}
        </>
      )}
    </SectionCard>
  );
}
