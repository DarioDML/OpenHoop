import type { SleepStage } from '@openhoop/analytics';
import type { DayRecord, StageEpochRow } from '@openhoop/core';
import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { formatHm, mainNightSpan } from '@/data/dailyDerived';
import { addDays } from '@/data/derived';
import { detailEpochsKey, type DetailContent } from '@/data/detailSheet';
import { stageBlocks, wakeBouts, type EpochBlock } from '@/data/sleepDerived';
import type { TermId } from '@/data/terms';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatClock } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Hypnogram } from '@/ui/Hypnogram';
import { stageColor } from '@/ui/StageSplit';
import { radius, spacing, useTheme } from '@/ui/theme';
import { displayedZones } from '@/ui/ZoneBar';

const EPOCH_TERMS: readonly TermId[] = ['latency', 'disturbances', 'stages'];
const LONG_WAKE_S = 5 * 60;
const CHART_H = 72;
const LONGEST_SHOWN = 3;

export interface DetailEpochs {
  byDay: ReadonlyMap<string, readonly StageEpochRow[]>;
  loaded: boolean;
}

/** Loads the stage epochs of the seven nights the sheet shows, in one read. */
export function useDetailEpochs(term: TermId, days: readonly DayRecord[], index: number): DetailEpochs {
  const { sleepStagesBetween } = useAppData();
  const [state, setState] = useState<{ key: string; byDay: ReadonlyMap<string, readonly StageEpochRow[]> } | null>(null);
  const nights = useMemo(() => {
    const end = days[index]?.day;
    if (end === undefined || !EPOCH_TERMS.includes(term)) return [];
    const from = addDays(end, -6);
    return days.filter((d) => d.day >= from && d.day <= end && (d.sleep.stages?.totals ?? null) !== null).flatMap((d) => {
      const span = mainNightSpan(d);
      return span === null ? [] : [{ key: detailEpochsKey(d), span }];
    });
  }, [term, days, index]);
  const key = nights.map((n) => `${n.key}:${n.span.onset}`).join('|');

  useEffect(() => {
    if (nights.length === 0) return;
    let cancelled = false;
    const from = Math.min(...nights.map((n) => n.span.onset));
    const to = Math.max(...nights.map((n) => n.span.offset)) + 1;
    const split = (epochs: readonly StageEpochRow[]): Map<string, StageEpochRow[]> =>
      new Map(nights.map((n) => [n.key, epochs.filter((e) => e.t >= n.span.onset && e.t <= n.span.offset)]));
    void sleepStagesBetween(from, to).then(
      (epochs) => {
        if (!cancelled) setState({ key, byDay: split(epochs) });
      },
      () => {
        if (!cancelled) setState({ key, byDay: new Map() });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [sleepStagesBetween, nights, key]);

  const current = state !== null && state.key === key;
  return { byDay: current ? state.byDay : new Map(), loaded: nights.length === 0 || current };
}

function SectionCard({ title, testID, children }: { title: string; testID: string; children: ReactNode }): ReactElement {
  return (
    <Card style={{ gap: spacing.sm }} testID={testID}>
      <AppText variant="capSmall" muted accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </Card>
  );
}

function blockText(block: EpochBlock, tzOffsetS: number): string {
  return `${formatClock(block.start, tzOffsetS)}–${formatClock(block.end, tzOffsetS)}`;
}

export function StageTiming({ day, stage, epochs, loaded }: { day: DayRecord; stage: SleepStage; epochs: readonly StageEpochRow[] | null; loaded: boolean }): ReactElement {
  const { t } = useT();
  const night = mainNightSpan(day);
  const blocks = epochs === null ? [] : stageBlocks(epochs, stage);
  const longest = [...blocks].sort((a, b) => b.end - b.start - (a.end - a.start)).slice(0, LONGEST_SHOWN).sort((a, b) => a.start - b.start);
  return (
    <SectionCard title={t('detail.when')} testID="detail-stage-timing">
      {night !== null && epochs !== null && epochs.length > 0 ? (
        <>
          <Hypnogram epochs={epochs} from={night.onset} to={night.offset + 1} tzOffsetS={day.tzOffsetS} highlight={stage} testID="detail-hypnogram" />
          <AppText variant="label" soft numeric testID="detail-stage-blocks">
            {t('detail.blocks.longest', {
              blocks: t(countKey(blocks.length, 'detail.blocks.one', 'detail.blocks.other'), { count: blocks.length }),
              times: longest.map((b) => blockText(b, day.tzOffsetS)).join(', '),
            })}
          </AppText>
        </>
      ) : (
        <AppText variant="body" muted testID="detail-stage-none">
          {loaded ? t('detail.stageNone') : t('sleepHome.loading')}
        </AppText>
      )}
    </SectionCard>
  );
}

export function WakeTimes({ day, epochs, loaded }: { day: DayRecord; epochs: readonly StageEpochRow[] | null; loaded: boolean }): ReactElement {
  const { t } = useT();
  const bouts = epochs === null ? [] : wakeBouts(epochs);
  return (
    <SectionCard title={t('detail.wakeWhen')} testID="detail-wake-times">
      {epochs === null || epochs.length === 0 ? (
        <AppText variant="body" muted>
          {loaded ? t('detail.stageNone') : t('sleepHome.loading')}
        </AppText>
      ) : bouts.length === 0 ? (
        <AppText variant="body" muted>
          {t('detail.wakeNone')}
        </AppText>
      ) : (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {bouts.map((bout, i) => {
              const time = formatClock(bout.start, day.tzOffsetS);
              const length = bout.end - bout.start;
              return (
                <View key={bout.start} testID={`detail-wake-${i}`}>
                  <Chip label={length >= LONG_WAKE_S ? t('detail.wakeLong', { time, minutes: Math.round(length / 60) }) : time} />
                </View>
              );
            })}
          </View>
          <AppText variant="caption" muted>
            {t('detail.wakeNote')}
          </AppText>
        </>
      )}
    </SectionCard>
  );
}

export function ZoneSources({ day, zone }: { day: DayRecord; zone: number }): ReactElement {
  const { t } = useT();
  const total = displayedZones(day.zoneSeconds)[zone] ?? 0;
  const rows = day.workouts
    .map((w) => ({ key: w.start, label: `${w.label ?? t('detail.workout')} ${formatClock(w.start, day.tzOffsetS)}`, seconds: displayedZones(w.zoneSeconds)[zone] ?? 0 }))
    .filter((row) => row.seconds >= 30);
  const outside = total - rows.reduce((sum, row) => sum + row.seconds, 0);
  const shown = outside >= 30 ? [...rows, { key: -1, label: t('detail.outside'), seconds: outside }] : rows;
  return (
    <SectionCard title={t('detail.sources')} testID="detail-zone-sources">
      {shown.length === 0 ? (
        <AppText variant="body" muted>
          {t('detail.sourcesNone')}
        </AppText>
      ) : (
        shown.map((row) => (
          <View key={row.key} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, minHeight: 28, alignItems: 'center' }}>
            <AppText variant="body" style={{ flexShrink: 1 }}>
              {row.label}
            </AppText>
            <AppText variant="bodyStrong" numeric>
              {formatHm(row.seconds)}
            </AppText>
          </View>
        ))
      )}
    </SectionCard>
  );
}

function barColor(colors: ReturnType<typeof useTheme>['colors'], content: DetailContent, term: TermId, stage: SleepStage | null, zone: number | null): string {
  if (stage !== null) return stageColor(colors, stage);
  if (zone !== null) return colors.zones[zone] ?? colors.metric.load;
  if (term === 'load' || content.unit === 'calories.unit') return colors.metric.load;
  return colors.metric.sleep;
}

interface Last7Props {
  content: DetailContent;
  term: TermId;
  name: string;
  night: boolean;
  noDays: boolean;
  stage: SleepStage | null;
  zone: number | null;
}

export function Last7Card({ content, term, name, night, noDays, stage, zone }: Last7Props): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const kind = night ? 'night' : 'day';
  const present = content.last7.filter((p): p is typeof p & { value: number } => p.value !== null);
  const band = content.band ?? null;
  const top = Math.max(...present.map((p) => p.value), band?.high ?? 0, 1e-9);
  const bottom = Math.min(0, ...present.map((p) => p.value));
  const span = top - bottom;
  const y = (v: number): number => ((top - v) / span) * CHART_H;
  const color = barColor(colors, content, term, stage, zone);
  const caption =
    content.typical !== undefined ? t(`detail.last7.inside.${kind}`, { inside: content.typical.inside, of: content.typical.of }) : t(`detail.last7.count.${kind}`, { count: present.length });
  return (
    <SectionCard title={t(`detail.last7.${kind}`)} testID="detail-last7">
      {present.length === 0 ? (
        <AppText variant="body" muted testID="detail-last7-empty">
          {t(noDays ? `detail.last7.none.${kind}` : `detail.last7.empty.${kind}`)}
        </AppText>
      ) : (
        <>
          <View accessible accessibilityRole="image" accessibilityLabel={t(`detail.last7.chart.${kind}`, { name })} style={{ height: CHART_H }} testID="detail-last7-chart">
            {band === null ? null : (
              <View
                testID="detail-last7-band"
                style={{ position: 'absolute', left: 0, right: 0, top: y(band.high), height: Math.max(2, y(band.low) - y(band.high)), backgroundColor: colors.surfaceAlt, borderRadius: radius.sm }}
              />
            )}
            <View style={{ flex: 1, flexDirection: 'row', gap: spacing.sm }}>
              {content.last7.map((point, i) => (
                <View key={point.day === '' ? i : point.day} style={{ flex: 1, height: CHART_H }}>
                  {point.value === null ? null : (
                    <View
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        top: y(Math.max(point.value, 0)),
                        height: Math.max(2, Math.abs(y(point.value) - y(0))),
                        borderRadius: 3,
                        backgroundColor: color,
                        opacity: i === content.last7.length - 1 ? 1 : 0.55,
                      }}
                    />
                  )}
                </View>
              ))}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            {content.last7.map((point, i) => (
              <AppText key={point.day === '' ? i : point.day} variant="caption" muted numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flex: 1, textAlign: 'center' }}>
                {point.label}
              </AppText>
            ))}
          </View>
        </>
      )}
      {present.length === 0 ? null : (
        <AppText variant="caption" muted testID="detail-last7-caption">
          {caption}
        </AppText>
      )}
    </SectionCard>
  );
}
