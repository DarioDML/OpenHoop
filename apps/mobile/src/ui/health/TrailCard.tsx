import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import type { PaceOfAging } from '@/data/bodyAgeDerived';
import { formatLongDay } from '@/data/dailyDerived';
import { TRAIL_MIN_WEEKS, TRAIL_PAUSED_WEEKS, TRAIL_STEADY_YEARS, TRAIL_WEEKS, trailChanges, type TrailMover, type TrailView } from '@/data/trailDerived';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import { TrailChart, type TrailTick } from '@/ui/health/TrailChart';
import { TRAIL_RULES, ageYounger, bloodRow, habitName, isNone, moverChip, moverCounted, trailPill, wasText, type TrailText } from '@/ui/health/trailText';
import { Icon } from '@/ui/Icon';
import { ListRow } from '@/ui/ListGroup';
import { dayMonth } from '@/ui/load/trendText';
import { Num } from '@/ui/Num';
import { radius, spacing, useTheme } from '@/ui/theme';

const EXAMPLE = [1.6, 1.72, 1.66, 1.8, 1.86, 1.78, 1.95, 2.02, 1.96, 2.1, 2.06, 2.2];
const PILL_DOTS: ReadonlyArray<readonly [number, number, number, number]> = [
  [4, 15, 1.6, 0.35],
  [9, 13, 1.8, 0.5],
  [14, 12, 2, 0.65],
  [19, 9, 2.2, 0.8],
  [25, 6, 3.2, 1],
];

interface ChartModel {
  slots: number;
  values: ReadonlyArray<number | null>;
  ghostTo: number | null;
  ticks: TrailTick[];
  label: string;
}

const TICK_ROOM = 0.4;

function roomBetween(a: number, b: number, slots: number): boolean {
  return Math.abs(b - a) / (slots - 1) >= TICK_ROOM;
}

export function chartModel(view: TrailView, today: string, text: TrailText): ChartModel {
  const { t, language } = text;
  const younger = view.weeks.map((w) => w.younger);
  const thisWeek = t('health.bodyAge.trail.thisWeek');
  const twelve: TrailTick[] = [
    { slot: 0, text: dayMonth(view.weeks[0]?.day ?? today, language), strong: false, end: false },
    { slot: Math.floor(TRAIL_WEEKS / 2), text: dayMonth(view.weeks[Math.floor(TRAIL_WEEKS / 2)]?.day ?? today, language), strong: false, end: false },
    { slot: TRAIL_WEEKS - 1, text: thisWeek, strong: true, end: true },
  ];
  switch (view.state) {
    case 'ready':
      return { slots: TRAIL_WEEKS, values: younger, ghostTo: null, ticks: twelve, label: t('health.bodyAge.trail.chart.ready', { from: ageYounger(view.then.younger, text), to: ageYounger(view.now.younger, text) }) };
    case 'paused':
      return { slots: TRAIL_WEEKS, values: younger, ghostTo: TRAIL_WEEKS - 1, ticks: twelve, label: t('health.bodyAge.trail.chart.paused', { last: formatLongDay(view.last, language) }) };
    case 'no-age':
      return { slots: TRAIL_WEEKS, values: EXAMPLE, ghostTo: null, ticks: [], label: t('health.bodyAge.trail.chart.no-age') };
    case 'building': {
      const label = t('health.bodyAge.trail.chart.building', { counted: view.counted, total: TRAIL_MIN_WEEKS });
      const firstIndex = view.weeks.findIndex((w) => w.younger !== null);
      if (firstIndex < 0) return { slots: TRAIL_MIN_WEEKS, values: [], ghostTo: TRAIL_MIN_WEEKS - 1, ticks: [], label };
      const lastIndex = view.weeks.length - 1 - [...view.weeks].reverse().findIndex((w) => w.younger !== null);
      const end = view.weeks.length - 1 - firstIndex + view.needed;
      const slots = end + 1;
      const values = Array.from({ length: slots }, (_, slot) => view.weeks[firstIndex + slot]?.younger ?? null);
      const first = view.weeks[firstIndex];
      const newest = view.weeks[lastIndex];
      const newestSlot = lastIndex - firstIndex;
      const ticks: TrailTick[] = [];
      const newestFits = newest !== undefined && roomBetween(newestSlot, end, slots);
      if (first !== undefined && newestSlot > 0 && (!newestFits || roomBetween(0, newestSlot, slots))) ticks.push({ slot: 0, text: dayMonth(first.day, language), strong: false, end: false });
      if (newest !== undefined && newestFits) ticks.push({ slot: newestSlot, text: newest.day === today ? thisWeek : dayMonth(newest.day, language), strong: true, end: false });
      if (view.from !== null) ticks.push({ slot: end, text: dayMonth(view.from, language), strong: false, end: true });
      return { slots, values, ghostTo: end, ticks, label };
    }
  }
}

interface MoverRow {
  key: string;
  title: string;
  subtitle: string;
  chip: string;
}

function moverRows(view: Extract<TrailView, { state: 'ready' }>, text: TrailText): MoverRow[] {
  const changed = view.movers.filter((m) => !isNone(m.change));
  const thenWeek = view.weeks.find((w) => w.day === view.then.day);
  const nowWeek = view.weeks.find((w) => w.day === view.now.day);
  const all = thenWeek === undefined || nowWeek === undefined ? view.movers : trailChanges(thenWeek, nowWeek);
  const unchanged = all.filter((m) => isNone(m.change));
  const row = (m: TrailMover): MoverRow => ({ key: m.id, title: habitName(m.id, text.t), subtitle: moverCounted(m, text), chip: moverChip(m, text) });
  const rows = changed.map(row);
  const only = unchanged[0];
  if (changed.length === view.movers.length || only === undefined) return rows;
  if (unchanged.length === 1) return [...rows, row(only)];
  return [
    ...rows,
    { key: 'others', title: text.t('health.bodyAge.trail.others', { count: unchanged.length }), subtitle: unchanged.map((m) => habitName(m.id, text.t)).join(', '), chip: text.t('health.bodyAge.trail.noChange') },
  ];
}

function Headline({ view, text }: { view: TrailView; text: TrailText }) {
  const { t, language } = text;
  const { colors } = useTheme();
  const word =
    view.state === 'ready' ? t(`health.bodyAge.trail.direction.${view.direction}`) : t(`health.bodyAge.trail.state.${view.state}`);
  let number: { value: string; unit: string } | null = null;
  let sub: string;
  switch (view.state) {
    case 'ready': {
      number = { value: formatNumber(Math.abs(view.moved), 1, language), unit: t('health.bodyAge.years') };
      const lead = t(`health.bodyAge.trail.lead.${view.direction}`, { weeks: view.spanWeeks, steady: formatNumber(TRAIL_STEADY_YEARS, 1, language) });
      sub = `${lead} ${wasText(view.then.younger, view.now.younger, text)}`;
      break;
    }
    case 'building':
      number = { value: formatNumber(view.counted, 0, language), unit: t('health.bodyAge.trail.unit', { total: TRAIL_MIN_WEEKS }) };
      sub = t('health.bodyAge.trail.sub.building', { total: TRAIL_MIN_WEEKS, counted: view.counted });
      break;
    case 'paused':
      sub = t('health.bodyAge.trail.sub.paused', { last: formatLongDay(view.last, language), weeks: TRAIL_PAUSED_WEEKS });
      break;
    case 'no-age':
      sub = t('health.bodyAge.trail.sub.no-age');
      break;
  }
  return (
    <View style={{ gap: spacing.xs }}>
      <AppText variant="title" testID="body-age-trail-word">
        {word}
      </AppText>
      {number === null ? null : (
        <Num size={40} unit={number.unit} unitSize={15} unitColor={colors.textMuted} testID="body-age-trail-number">
          {number.value}
        </Num>
      )}
      <AppText variant="label" soft testID="body-age-trail-sub">
        {sub}
      </AppText>
    </View>
  );
}

function noteFor(view: TrailView, { t }: TrailText): string {
  switch (view.state) {
    case 'ready':
      return t('health.bodyAge.trail.note.ready', { weeks: TRAIL_RULES.windowWeeks });
    case 'building':
      return view.counted === 0 ? t('health.bodyAge.trail.note.empty', { total: TRAIL_MIN_WEEKS }) : t('health.bodyAge.trail.note.building');
    case 'paused':
      return t('health.bodyAge.trail.note.paused', { worn: TRAIL_RULES.worn, window: TRAIL_RULES.window });
    case 'no-age':
      return t('health.bodyAge.trail.note.no-age');
  }
}

function Divided({ children }: { children: ReactElement }) {
  const { colors } = useTheme();
  return <View style={{ borderTopWidth: 1, borderTopColor: colors.border }}>{children}</View>;
}

interface CardProps {
  view: TrailView;
  pace: PaceOfAging;
  today: string;
  onInfo: () => void;
  onBlood: () => void;
}

export function TrailCard({ view, pace, today, onInfo, onBlood }: CardProps) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const text: TrailText = { t, language };
  const chart = chartModel(view, today, text);
  const span =
    view.state === 'building'
      ? t('health.bodyAge.trail.span.building', { counted: view.counted, total: TRAIL_MIN_WEEKS })
      : view.state === 'no-age'
        ? t('health.bodyAge.trail.span.no-age')
        : t(`health.bodyAge.trail.span.${view.state}`, { weeks: view.state === 'ready' ? view.spanWeeks : TRAIL_WEEKS });
  const format = (value: number): string => formatNumber(value, 1, language);
  return (
    <Card testID="body-age-trail">
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('health.bodyAge.trail.infoLabel')}
          onPress={onInfo}
          testID="body-age-trail-info"
          style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1, opacity: pressed ? 0.7 : 1 })}>
          <AppText variant="cardTitle" style={{ flexShrink: 1 }}>
            {t('health.bodyAge.trail.title')}
          </AppText>
          <Icon name="info" size={20} color={colors.textMuted} />
        </Pressable>
        <AppText variant="label" muted style={{ flexShrink: 1, textAlign: 'right' }} testID="body-age-trail-span">
          {span}
        </AppText>
      </View>
      <Headline view={view} text={text} />
      <TrailChart
          title={t('health.bodyAge.trail.axis')}
          titleBelowZero={t('health.bodyAge.trail.axisBelow')}
          zeroLabel={t('health.bodyAge.trail.zero')}
          slots={chart.slots}
          values={chart.values}
          ghostTo={chart.ghostTo}
          example={view.state === 'no-age'}
          faded={view.state === 'paused'}
          ticks={chart.ticks}
          format={format}
          label={chart.label}
          testID="body-age-trail-chart"
        />
      <AppText variant="label" muted testID="body-age-trail-note">
        {noteFor(view, text)}
      </AppText>
      {view.state === 'building' ? (
        <Divided>
          <ListRow
            testID="body-age-trail-when"
            icon={{ icon: 'calendar', color: colors.textMuted, background: colors.surfaceAlt }}
            title={view.from === null ? t('health.bodyAge.trail.when.none') : t('health.bodyAge.trail.when.date', { day: formatLongDay(view.from, language) })}
            subtitle={
              view.from === null
                ? t('health.bodyAge.trail.when.noneNote', { worn: TRAIL_RULES.worn, window: TRAIL_RULES.window })
                : t('health.bodyAge.trail.when.dateNote', { worn: TRAIL_RULES.worn, window: TRAIL_RULES.window })
            }
          />
        </Divided>
      ) : null}
      {view.state === 'no-age' ? <Button label={t('health.vo2max.editProfile')} variant="secondary" onPress={() => router.push('/you/edit')} testID="body-age-trail-profile" /> : null}
      {view.state === 'ready' ? (
        <Divided>
          <View style={{ paddingTop: spacing.md }} testID="body-age-trail-moved">
            <AppText variant="caption" muted style={{ fontWeight: '600' }}>
              {t('health.bodyAge.trail.moved', { weeks: view.spanWeeks })}
            </AppText>
            {moverRows(view, text).map((row) => (
              <ListRow key={row.key} testID={`body-age-trail-mover-${row.key}`} title={row.title} subtitle={row.subtitle} right={<Chip label={row.chip} />} />
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={onInfo}
              testID="body-age-trail-habits"
              style={({ pressed }) => ({ alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, opacity: pressed ? 0.7 : 1 })}>
              <AppText variant="link">{t('health.bodyAge.trail.allHabits')}</AppText>
              <Icon name="chevronRight" size={18} color={colors.link} />
            </Pressable>
          </View>
        </Divided>
      ) : null}
      <Divided>
        <ListRow
          testID="body-age-trail-blood"
          icon={{ icon: 'flask', color: colors.positive, background: colors.tint.health }}
          title={t('health.bodyAge.blood.title')}
          subtitle={bloodRow(pace, text)}
          onPress={onBlood}
        />
      </Divided>
    </Card>
  );
}

export function TrailPill({ view, onPress }: { view: TrailView; onPress: () => void }) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const label = trailPill(view, { t, language });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID="body-age-trail-pill"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        minHeight: 44,
        maxWidth: '100%',
        paddingLeft: spacing.md,
        paddingRight: spacing.lg,
        paddingVertical: spacing.xs,
        borderRadius: radius.pill,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.borderStrong,
        opacity: pressed ? 0.8 : 1,
      })}>
      <Svg width={30} height={20}>
        {PILL_DOTS.map(([cx, cy, r, o]) => (
          <Circle key={cx} cx={cx} cy={cy} r={r} fill={colors.positive} fillOpacity={o} />
        ))}
      </Svg>
      <AppText variant="bodyStrong" style={{ flexShrink: 1 }} testID="body-age-trail-pill-text">
        {label}
      </AppText>
      <Icon name="chevronDown" size={16} color={colors.textMuted} />
    </Pressable>
  );
}
