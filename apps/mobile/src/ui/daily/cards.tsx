import type { DayRecord } from '@openhoop/core';
import type { StressLevel } from '@openhoop/analytics';
import { router, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';

import { dayEntries, type ActivityEntry } from '@/data/activities';
import { coachCheckIns } from '@/coach/checkIns';
import { useAppData } from '@/data/context';
import { usePlannerWake } from '@/data/usePlannerWake';
import { LOAD_DAY_MIN, stepsForDay } from '@/data/activityDerived';
import { MIN_BASELINE_NIGHTS, addDays, weekStart } from '@/data/derived';
import { buildingProgress } from '@/data/progress';
import { termName, type TermId } from '@/data/terms';
import { caloriesForDay } from '@/data/energyDerived';
import { useWeightKg } from '@/data/useWeight';
import { hiddenMetrics } from '@/data/stealth';
import { stressForDay } from '@/data/stressDerived';
import { formatHm, formatMinutes, mainPeriod, vitalsSummary, weekProgress } from '@/data/dailyDerived';
import { planInputFor } from '@/data/planInput';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { tonightNeedS } from '@/data/sleepDerived';
import { defaultPlan, planWeek, type GoalProgress, type PlanGoal, type WeeklyPlan } from '@/data/weeklyPlan';
import { deviceTzOffsetS } from '@/lib/dates';
import { confirmedAlarm, nextRing } from '@/data/alarm';
import type { AlarmView } from '@/data/types';
import { strengthWeek } from '@/data/strength';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatClock, formatDuration, formatNumber, todayIso } from '@/lib/format';
import { displayLoadThreshold, formatLoad, LOAD_DISPLAY_MAX, toDisplayLoad } from '@/lib/loadDisplay';
import { openTab } from '@/lib/openTab';
import { temperatureIn, unitText, useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Card, CardHeader } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import { CoachMark } from '@/ui/CoachAsk';
import { useExplain, type ExplainTarget } from '@/ui/explain/ExplainProvider';
import { Icon, type IconName } from '@/ui/Icon';
import { trailFitsInline, useLayout } from '@/ui/layout';
import { tile } from '@/ui/manage/tiles';
import { MetricTile } from '@/ui/MetricTile';
import { Num } from '@/ui/Num';
import { levelWord, spokenParts } from '@/ui/levelWord';
import { PARITY } from '@/ui/parity';
import { formatDayRange } from '@/ui/plan/goals';
import { stressColor } from '@/ui/health/StressLevels';
import { HiddenMark, useHidden } from '@/ui/HiddenMark';
import { radius, spacing, useTheme, type ColorTokens } from '@/ui/theme';

import { entryHref, entryTitle } from '@/ui/activity/entries';

import { GoalSeal, IconTile, ProgressBar, SectionTitle, WeekDots, weekDotsMinWidth } from './bits';
import { briefSlot, briefSummary, tonightBedtime } from './briefText';
import { METRIC_SPECS, TILE_TERM, slugForTile, vitalRoute } from './metrics';
import { pastDayOf, withDay } from './useDayParam';
import { useUsual } from './useUsual';

interface DayProps {
  days: readonly DayRecord[];
  index: number;
}

interface TileCardProps extends DayProps {
  big?: boolean;
}

function halfCard(compact: boolean): ViewStyle {
  return { flexGrow: 1, flexShrink: 1, flexBasis: compact ? '100%' : 160, minWidth: 140 };
}

function TileLine({
  icon,
  title,
  titleColor,
  detail,
  testID,
  detailTestID,
}: {
  icon: ReactNode;
  title: string;
  titleColor?: string;
  detail: string;
  testID?: string;
  detailTestID?: string;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      {icon}
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="name" color={titleColor} testID={testID}>
          {title}
        </AppText>
        <AppText variant="label" muted numeric testID={detailTestID}>
          {detail}
        </AppText>
      </View>
    </View>
  );
}

function vitalsHref(pastDay: string | null): Href {
  return pastDay === null ? '/health?range=day' : `/health?day=${encodeURIComponent(pastDay)}&range=day`;
}

export function VitalsCard({ days, index, big = false }: TileCardProps) {
  const { t, reason } = useT();
  const { colors } = useTheme();
  const { compact } = useLayout();
  const summary = vitalsSummary(days, index);
  const allIn = summary.inRange === summary.measured;
  const style = tile(colors, allIn ? 'check' : 'alert', 'neutral');
  const statement = t('home.vitalsOf', { inRange: summary.inRange, measured: summary.measured });
  return (
    <Card
      href={vitalsHref(pastDayOf(days, index))}
      testID="card-vitals"
      accessibilityLabel={summary.measured > 0 ? `${t('home.vitals')}. ${statement} ${t('home.vitalsInside')}` : t('home.vitals')}
      style={[halfCard(compact), { gap: 12 }]}>
      <TileHead title={t('home.vitals')} />
      {summary.measured > 0 && big ? (
        <>
          <Num size={40} testID="vitals-count">
            {statement}
          </Num>
          <AppText variant="label" muted>
            {t('home.vitalsInside')}
          </AppText>
        </>
      ) : summary.measured > 0 ? (
        <TileLine icon={<IconTile tile={style} size={40} />} title={statement} detail={t('home.vitalsInside')} testID="vitals-count" />
      ) : summary.calibrating ? (
        <TileLine
          icon={<IconTile tile={tile(colors, 'check', 'neutral')} size={40} />}
          title={t('home.vitalsMeasured', { count: summary.withValue, total: summary.total })}
          detail={t('home.vitalsRangesFrom', { night: MIN_BASELINE_NIGHTS + 1 })}
          testID="vitals-count"
        />
      ) : (
        <AppText variant="bodyStrong" muted>
          {reason('no-data')}
        </AppText>
      )}
    </Card>
  );
}

function TileHead({ title }: { title: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
      <AppText variant="name" style={{ flexShrink: 1 }}>
        {title}
      </AppText>
      <Icon name="chevronRight" color={colors.textMuted} size={16} />
    </View>
  );
}

function stressSoft(colors: ColorTokens, level: StressLevel): string {
  if (level === 'high') return colors.negativeSoft;
  if (level === 'medium') return colors.warningSoft;
  return colors.positiveSoft;
}

export function StressCard({ days, index, big = false }: TileCardProps) {
  const { t, language, reason } = useT();
  const { compact } = useLayout();
  const { colors } = useTheme();
  const day = days[index];
  const view = stressForDay(day);
  const hidden = useHidden()('stress');
  const latest = hidden ? null : view.latest;
  const { why } = useExplain();
  const building = !hidden && latest === null && index === days.length - 1 && buildingProgress('stress', days, index) !== null;
  const target: ExplainTarget = {
    term: 'stress',
    index,
    shown: { value: latest ? formatNumber(latest.score, 1, language) : null, unit: null, reason: view.reason },
  };
  const score = latest ? formatNumber(latest.score, 1, language) : null;
  const detail = latest && day && score !== null ? t('stress.tileDetail', { score, time: formatClock(latest.t, day.tzOffsetS) }) : '';
  return (
    <Card
      href={withDay('/health/stress', pastDayOf(days, index))}
      testID="card-stress"
      accessibilityLabel={hidden ? t('stealth.hiddenA11y', { label: termName('stress', t) }) : spokenParts([termName('stress', t), latest ? t(`stress.level.${latest.level}`) : null, detail, levelWord(t, PARITY.stress)])}
      style={[halfCard(compact), { gap: 12 }]}>
      <TileHead title={termName('stress', t)} />
      {hidden ? (
        <View style={{ gap: 4 }}>
          <View style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center' }}>
            <HiddenMark size="inline" testID="stress-tile-hidden" />
          </View>
          <AppText variant="label" muted numberOfLines={2}>
            {t('set.stealthMode')}
          </AppText>
        </View>
      ) : latest && day && score !== null && big ? (
        <>
          <Num size={40} testID="stress-tile-score">
            {score}
          </Num>
          <AppText variant="name" color={stressColor(colors, latest.level)} testID="stress-tile-level">
            {t(`stress.level.${latest.level}`)}
          </AppText>
          <AppText variant="label" muted numeric testID="stress-tile-time">
            {detail}
          </AppText>
        </>
      ) : latest && day && score !== null ? (
        <TileLine
          icon={
            <IconTile tile={{ icon: 'pulse', color: stressColor(colors, latest.level), background: stressSoft(colors, latest.level) }} size={40}>
              <Num size={18} color={stressColor(colors, latest.level)} testID="stress-tile-score" maxFontSizeMultiplier={1}>
                {score}
              </Num>
            </IconTile>
          }
          title={t(`stress.level.${latest.level}`)}
          titleColor={stressColor(colors, latest.level)}
          detail={detail}
          testID="stress-tile-level"
          detailTestID="stress-tile-time"
        />
      ) : building ? (
        <Pressable accessibilityRole="button" testID="stress-tile-why" onPress={() => why(target)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <IconTile tile={tile(colors, 'clock')} size={40} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="name" muted testID="stress-tile-reason">
              {t('stress.notYet')}
            </AppText>
            <AppText variant="label" muted>
              {t('stress.needsCalm')}
            </AppText>
          </View>
        </Pressable>
      ) : (
        <AppText variant="bodyStrong" muted testID="stress-tile-reason">
          {view.calibrating ? t('stress.calibratingTitle') : view.reason === 'low-coverage' ? t('stress.noWindows') : reason(view.reason ?? 'no-data')}
        </AppText>
      )}
    </Card>
  );
}

export function MorningBriefCard({ days, index }: DayProps) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { userData, cycle } = useAppData();
  const wake = usePlannerWake(days, index);
  const evening = briefSlot(new Date(), index === days.length - 1) === 'evening';
  const summary = evening ? [] : briefSummary(t, language, days, index, userData, loadTargetsHidden(userData.pregnancyPrefs, cycle), hiddenMetrics(userData.stealthMode), wake?.minutes ?? null);
  return (
    <Card
      href="/brief"
      testID="card-brief"
      accessibilityLabel={evening ? t('home.evening') : t('home.brief')}
      style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name={evening ? 'moon' : 'sun'} color={evening ? colors.purple : colors.gold} size={22} />
        <AppText variant="cardTitle" style={{ flex: 1 }} testID={evening ? 'card-brief-evening' : undefined}>
          {evening ? t('home.evening') : t('home.brief')}
        </AppText>
        <Icon name="chevronRight" color={colors.textMuted} size={18} />
      </View>
      {evening ? (
        <AppText variant="lead" soft>
          {t('home.eveningTeaser')}
        </AppText>
      ) : summary.length > 0 ? (
        <AppText variant="lead" soft testID="card-brief-text">
          {summary.join(' ')}
        </AppText>
      ) : (
        <AppText variant="body" muted>
          {t('home.briefEmpty')}
        </AppText>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <AppText variant="link" color={colors.purple}>
          {t('home.readMore')}
        </AppText>
        {evening ? (
          <Pressable accessibilityRole="link" onPress={() => router.push('/brief?slot=morning')} hitSlop={8} testID="card-brief-morning" style={{ minHeight: 44, justifyContent: 'center' }}>
            <AppText variant="link">{t('home.brief')}</AppText>
          </Pressable>
        ) : null}
      </View>
    </Card>
  );
}

export function CoachPill() {
  const { t } = useT();
  const { colors } = useTheme();
  const { days, userData } = useAppData();
  const checkIns = coachCheckIns(days, userData.coach, todayIso(new Date())).length;
  return (
    <Pressable
      testID="coach-pill"
      accessibilityRole="button"
      accessibilityLabel={t('home.askCoach')}
      onPress={() => router.push('/coach')}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        minHeight: 56,
        paddingLeft: spacing.sm,
        paddingRight: spacing.lg,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.coach.surface,
        opacity: pressed ? 0.8 : 1,
      })}>
      <CoachMark />
      <AppText variant="body" muted style={{ flex: 1 }}>
        {t('home.askCoach')}
      </AppText>
      {checkIns > 0 ? <Chip label={t('coach.checkIn.title')} tone="purple" small testID="coach-pill-check-in" /> : null}
    </Pressable>
  );
}

interface ActionButtonProps {
  label: string;
  href: Href;
  filled: boolean;
  testID: string;
}

function ActionButton({ label, href, filled, testID }: ActionButtonProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => openTab(href)}
      style={({ pressed }) => ({
        flexGrow: 1,
        flexBasis: 150,
        minHeight: 52,
        paddingHorizontal: spacing.md,
        flexDirection: 'row',
        gap: spacing.sm,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.pill,
        borderWidth: 2,
        borderColor: colors.primary,
        backgroundColor: filled ? colors.primary : 'transparent',
        opacity: pressed ? 0.8 : 1,
      })}>
      {filled ? null : <Icon name="plus" color={colors.text} size={18} strokeWidth={2} />}
      <AppText variant="action" color={filled ? colors.primaryOn : colors.text} numberOfLines={2} style={{ textAlign: 'center', flexShrink: 1 }}>
        {label}
      </AppText>
    </Pressable>
  );
}

interface DayRowProps {
  icon: IconName;
  iconColor: string;
  tileColor: string;
  value: string;
  unit: string;
  title: string;
  span: string;
  fraction: number | null;
  barColor: string;
  href: Href;
  a11y: string;
  testID?: string;
}

function DayRow({ icon, iconColor, tileColor, value, unit, title, span, fraction, barColor, href, a11y, testID }: DayRowProps) {
  const { colors } = useTheme();
  return (
    <Card href={href} testID={testID} accessibilityLabel={a11y} style={{ padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <View
        style={{
          width: 104,
          minHeight: 60,
          borderRadius: radius.sm,
          backgroundColor: tileColor,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.sm,
          paddingVertical: 6,
          paddingHorizontal: 4,
        }}>
        <Icon name={icon} color={iconColor} size={18} />
        <View style={{ alignItems: 'flex-start', flexShrink: 1 }}>
          <Num size={26} adjustsFontSizeToFit maxFontSizeMultiplier={1.1} style={{ maxWidth: 66 }}>
            {value}
          </Num>
          <AppText variant="caption" soft maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit>
            {unit}
          </AppText>
        </View>
      </View>
      <View style={{ flex: 1, gap: 5, minWidth: 0 }} testID={testID === undefined ? undefined : `${testID}-body`}>
        <AppText variant="name" testID={testID === undefined ? undefined : `${testID}-title`}>
          {title}
        </AppText>
        <AppText variant="label" muted numeric testID={testID === undefined ? undefined : `${testID}-span`}>
          {span}
        </AppText>
        {fraction === null ? null : <ProgressBar fraction={fraction} color={barColor} height={3} />}
      </View>
      <Icon name="chevronRight" color={colors.textMuted} size={18} />
    </Card>
  );
}

function entryValue(entry: ActivityEntry, language: 'nl' | 'en'): string {
  if (entry.metrics.load !== null) return formatLoad(entry.metrics.load, language);
  return formatHm(entry.metrics.activeS);
}

interface MyDayProps extends DayProps {
  actions?: boolean;
}

export function MyDayCard({ days, index, actions = true }: MyDayProps) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { activities } = useAppData();
  const day = days[index];
  if (!day) return null;
  const main = mainPeriod(day);
  const entries = dayEntries(days, day, activities);
  const need = day.sleep.need.value;
  return (
    <View style={{ gap: spacing.md }} testID="card-myday">
      <SectionTitle title={actions ? t('home.myDay') : t('home.thatDay')} />
      {main ? (
        <DayRow
          testID="row-last-sleep"
          icon="moon"
          iconColor={colors.purple}
          tileColor={colors.purpleSoft}
          value={formatHm(main.asleepS)}
          unit={t('home.rowAsleep')}
          title={t('home.lastSleep')}
          span={[t('home.rowSpan', { from: formatClock(main.onset, day.tzOffsetS), to: formatClock(main.offset, day.tzOffsetS) }), ...(need === null ? [] : [t('home.rowNeed', { need: formatHm(need) })])].join(', ')}
          fraction={need === null || need <= 0 ? null : main.asleepS / need}
          barColor={colors.metric.sleep}
          href={`/sleep?day=${day.day}&range=day`}
          a11y={`${t('home.lastSleep')}, ${formatDuration(t, main.asleepS)}`}
        />
      ) : (
        <Card style={{ minHeight: 56, justifyContent: 'center' }}>
          <AppText variant="body" muted>
            {t('home.noSleepRow')}
          </AppText>
        </Card>
      )}
      {entries.map((entry) => {
        const title = entryTitle(t, entry);
        return (
          <DayRow
            key={entry.key}
            testID={`row-entry-${entry.key}`}
            icon="run"
            iconColor={colors.metric.loadBright}
            tileColor={colors.accentSoft}
            value={entryValue(entry, language)}
            unit={entry.metrics.load === null ? t('home.rowActive') : termName('load', t)}
            title={entry.kind === 'detected' ? t('home.rowDetectedTitle', { title }) : title}
            span={`${t('home.rowSpan', { from: formatClock(entry.start, day.tzOffsetS), to: formatClock(entry.end, day.tzOffsetS) })}, ${formatDuration(t, entry.metrics.activeS)}`}
            fraction={entry.metrics.load === null ? null : toDisplayLoad(entry.metrics.load) / LOAD_DISPLAY_MAX}
            barColor={colors.metric.loadBright}
            href={entryHref(entry, day.day, entry.id === null ? day.workouts.findIndex((w) => w.start === entry.detectedStart) : null)}
            a11y={
              entry.metrics.load === null
                ? `${title}, ${formatDuration(t, entry.metrics.activeS)}`
                : `${title}, ${t('activity.load.value', { value: entryValue(entry, language) })}`
            }
          />
        );
      })}
      {actions ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
          <ActionButton testID="btn-add-activity" label={t('home.addActivity')} href="/action-center" filled={false} />
          <ActionButton testID="btn-start-activity" label={t('home.startActivity')} href="/activity/start" filled />
        </View>
      ) : null}
    </View>
  );
}

interface WeekRowProps {
  label: string;
  a11y: string;
  children: ReactNode;
  value: string;
  met: boolean;
  caption?: string;
  minMiddle?: number;
  testID: string;
}

const WEEK_LABEL_DP = 84;

function WeekRow({ label, a11y, children, value, met, caption, minMiddle = weekDotsMinWidth(7), testID }: WeekRowProps) {
  const { t } = useT();
  const { colors } = useTheme();
  const [rowWidth, setRowWidth] = useState<number | null>(null);
  const [trailWidth, setTrailWidth] = useState<number | null>(null);
  const inline = trailFitsInline(rowWidth, WEEK_LABEL_DP + spacing.md * 2, trailWidth, minMiddle);
  const trail = (
    <View
      onLayout={(event) => setTrailWidth(event.nativeEvent.layout.width)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0, alignSelf: inline ? undefined : 'flex-start', marginLeft: inline ? 0 : WEEK_LABEL_DP + spacing.md }}
      testID={`${testID}-trail`}>
      {met ? <GoalSeal label={t('home.week.goalMet')} testID={`${testID}-seal`} /> : null}
      <AppText variant="label" numeric color={met ? colors.positive : colors.textMuted} testID={testID}>
        {value}
      </AppText>
    </View>
  );
  return (
    <View
      accessible
      accessibilityLabel={[`${a11y}: ${value}`, met ? t('home.week.goalMet') : null, caption ?? null].filter((part): part is string => part !== null).join(', ')}
      style={{ gap: 4 }}>
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 28 }}
        onLayout={(event) => setRowWidth(event.nativeEvent.layout.width)}
        testID={`${testID}-row`}>
        <AppText variant="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ width: WEEK_LABEL_DP }}>
          {label}
        </AppText>
        <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
        {inline ? trail : null}
      </View>
      {inline ? null : trail}
      {caption === undefined ? null : (
        <AppText variant="caption" muted testID={`${testID}-caption`} style={{ paddingLeft: WEEK_LABEL_DP + spacing.md }}>
          {caption}
        </AppText>
      )}
    </View>
  );
}

const GOAL_TEST_ID: Readonly<Record<PlanGoal, string>> = { loadDays: 'week-load', sleepScore: 'week-sleep', strength: 'week-strength', steps: 'week-steps' };

function GoalRow({ goal, plan }: { goal: GoalProgress; plan: WeeklyPlan }) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const testID = GOAL_TEST_ID[goal.goal];
  const met = goal.state === 'met' && goal.target > 0;
  const fmt = (value: number): string => formatNumber(Math.round(value), 0, language);
  const compactSteps = (value: number): string => (value >= 1000 ? t('home.week.thousands', { value: formatNumber(value / 1000, 1, language) }) : fmt(value));
  const label =
    goal.goal === 'loadDays'
      ? t('home.week.loadRule', { threshold: displayLoadThreshold(LOAD_DAY_MIN) })
      : goal.goal === 'sleepScore'
        ? t('home.week.sleepRuleShort', { min: plan.sleepScoreMin })
        : goal.goal === 'strength'
          ? t('home.week.strengthMinutes')
          : t('home.week.stepsADay');
  const value =
    goal.goal === 'steps'
      ? t('home.week.of', { done: compactSteps(goal.measured === 0 ? 0 : goal.done / goal.measured), target: compactSteps(plan.steps) })
      : t('home.week.of', { done: fmt(goal.done), target: fmt(goal.target) });
  const color = goal.goal === 'sleepScore' ? colors.metric.sleep : goal.goal === 'strength' ? colors.purple : colors.metric.loadBright;
  const fraction = goal.goal === 'steps' ? (plan.steps <= 0 || goal.measured === 0 ? 0 : goal.done / goal.measured / plan.steps) : goal.target <= 0 ? 0 : goal.done / goal.target;
  return (
    <View accessible accessibilityLabel={[`${label}: ${value}`, met ? t('home.week.goalMet') : null].filter((part): part is string => part !== null).join(', ')} style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md }} testID={`${testID}-row`}>
        <AppText variant="body" style={{ flexShrink: 1 }}>
          {label}
        </AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }} testID={`${testID}-trail`}>
          {met ? <GoalSeal label={t('home.week.goalMet')} testID={`${testID}-seal`} /> : null}
          <AppText variant="bodyStrong" soft numeric testID={testID}>
            {value}
          </AppText>
        </View>
      </View>
      <ProgressBar fraction={fraction} color={color} height={5} testID={`${testID}-bar`} />
    </View>
  );
}

export function WeekCard({ days, index }: DayProps) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { userData, strength, activities, healthConnect } = useAppData();
  const day = days[index];
  if (!day) return null;
  const plan = userData.weeklyPlan;
  const input = planInputFor(days, strength.sessions, activities, healthConnect.state.steps, userData, day.day, new Date());

  if (plan !== null && plan.goals.length === 0) {
    return (
      <Card testID="card-week" style={{ gap: spacing.md }}>
        <CardHeader title={t('home.thisWeek')} action={`${t('home.weeklyPlan')} ›`} href="/week?range=week" />
        <AppText variant="body" muted>
          {t('home.week.noGoals')}
        </AppText>
        <Button label={t('home.week.setUp')} variant="secondary" onPress={() => router.push('/week/setup')} testID="week-set-up" />
      </Card>
    );
  }

  if (plan !== null) {
    const week = planWeek(plan, input);
    return (
      <Card href="/week?range=week" testID="card-week" accessibilityLabel={t('home.thisWeek')} style={{ gap: spacing.lg }}>
        <CardHeader title={t('home.thisWeek')} action={`${formatDayRange(weekStart(day.day), addDays(weekStart(day.day), 6), language)} ›`} href="/week?range=week" />
        {week.goals.map((goal) => (
          <GoalRow key={goal.goal} goal={goal} plan={plan} />
        ))}
      </Card>
    );
  }

  const progress = weekProgress(days, day.day);
  const strengthDots = strengthWeek(strength.sessions, day.day);
  const strengthMinutes = planWeek({ ...defaultPlan(userData.stepsGoal), goals: ['strength'] }, input).goals[0]?.done ?? 0;
  return (
    <Card href="/week?range=week" testID="card-week" accessibilityLabel={t('home.thisWeek')} style={{ gap: spacing.lg }}>
      <CardHeader title={t('home.thisWeek')} action={`${t('home.weeklyPlan')} ›`} href="/week?range=week" />
      <WeekRow label={termName('load', t)} a11y={t('home.weekActive')} value={t(countKey(progress.loadCount, 'home.week.daysCountOne', 'home.week.daysCount'), { count: progress.loadCount })} met={false} testID="week-load">
        <WeekDots dots={progress.loadDots} color={colors.metric.loadBright} />
      </WeekRow>
      <WeekRow
        label={t('home.week.sleep')}
        a11y={t('home.weekSleep')}
        value={t(countKey(progress.sleepCount, 'home.week.nightsCountOne', 'home.week.nightsCount'), { count: progress.sleepCount })}
        caption={t('home.weekSleep')}
        met={false}
        testID="week-sleep">
        <WeekDots dots={progress.sleepDots} color={colors.purple} />
      </WeekRow>
      <WeekRow
        label={t('strength.week.label')}
        a11y={t('strength.week.label')}
        value={t('home.week.strengthNoGoal', { count: strengthDots.count, minutes: strengthMinutes })}
        met={false}
        testID="week-strength">
        <WeekDots dots={strengthDots.dots} color={colors.metric.loadBright} />
      </WeekRow>
    </Card>
  );
}

export function alarmValue(alarm: AlarmView, nowS: number): { time: string | null; armed: boolean } {
  const armed = confirmedAlarm(alarm.armed, nowS);
  if (armed !== null) return { time: formatClock(armed.wakeAt, deviceTzOffsetS(new Date(armed.wakeAt * 1000))), armed: true };
  return { time: alarm.plan.enabled ? formatMinutes(nextRing(alarm.plan, new Date(nowS * 1000)).minutes) : null, armed: false };
}

export function AlarmSummary({ testID }: { testID: string }) {
  const { t } = useT();
  const { alarm } = useAppData();
  const value = alarmValue(alarm, Math.floor(Date.now() / 1000));
  return (
    <View style={{ gap: 4 }}>
      <AppText variant="bodyStrong" numeric muted={value.time === null} testID={`${testID}-time`}>
        {value.time ?? t('alarm.status.off')}
      </AppText>
      <AppText variant="caption" muted testID={`${testID}-state`}>
        {value.time === null ? t('alarm.summary.off') : value.armed ? t('alarm.summary.armed') : t('alarm.summary.pending')}
      </AppText>
    </View>
  );
}

export function AlarmCard({ testID, onPress }: { testID: string; onPress?: () => void }) {
  const { t } = useT();
  return (
    <Card href={onPress === undefined ? '/sleep/tonight?section=alarm' : undefined} onPress={onPress} testID={testID} accessibilityLabel={t('home.alarm')} style={{ flex: 1, gap: 6 }}>
      <AppText variant="name">
        {`${t('home.alarm')} ›`}
      </AppText>
      <AlarmSummary testID={testID} />
    </Card>
  );
}

export function TonightCard({ days, index }: DayProps) {
  const { t } = useT();
  const { colors } = useTheme();
  const { alarm } = useAppData();
  const wake = usePlannerWake(days, index);
  const day = days[index];
  if (!day) return null;
  const bedtime = tonightBedtime(days, index, wake?.minutes ?? null);
  const need = tonightNeedS(days, index);
  const value = alarmValue(alarm, Math.floor(Date.now() / 1000));
  const parts = [need === null ? t('home.tonightNoNeed') : t('home.tonightNeed', { need: formatHm(need) })];
  if (value.time !== null) parts.push(t('home.tonightAlarmMode', { mode: t(`alarm.mode.${alarm.plan.mode}`) }));
  else if (bedtime) parts.push(t('home.tonightWake', { wake: bedtime.wake }));
  return (
    <Card testID="card-tonight" style={{ gap: 12 }}>
      <CardHeader title={t('home.tonight')} chevron href="/sleep/tonight" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('home.bedtime')}: ${bedtime ? bedtime.bed : t('home.tonightNoBed')}`}
          onPress={() => router.push('/sleep/tonight')}
          style={{ flexGrow: 1, flexBasis: 110, gap: 4, minHeight: 44 }}
          testID="tonight-planner">
          <AppText variant="label" muted>
            {t('home.bedtime')}
          </AppText>
          {bedtime ? (
            <Num size={32} testID="tonight-bed">
              {bedtime.bed}
            </Num>
          ) : (
            <AppText variant="bodyStrong" muted testID="tonight-bed">
              {t('home.tonightNoBed')}
            </AppText>
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('home.alarm')}: ${value.time ?? t('alarm.status.off')}`}
          onPress={() => router.push('/sleep/tonight?section=alarm')}
          style={{ flexGrow: 1, flexBasis: 110, gap: 4, minHeight: 44 }}
          testID="tonight-alarm">
          <AppText variant="label" muted>
            {t('home.alarm')}
          </AppText>
          {value.time === null ? (
            <AppText variant="bodyStrong" muted testID="tonight-alarm-time">
              {t('alarm.status.off')}
            </AppText>
          ) : (
            <Num size={32} testID="tonight-alarm-time">
              {value.time}
            </Num>
          )}
          <AppText variant="label" color={value.time !== null && !value.armed ? colors.warning : colors.textMuted} testID="tonight-alarm-state">
            {value.time === null ? t('alarm.summary.off') : value.armed ? t('alarm.summary.armed') : t('alarm.summary.pending')}
          </AppText>
        </Pressable>
      </View>
      <AppText variant="label" muted testID="tonight-note">
        {parts.join('. ')}
      </AppText>
    </Card>
  );
}

export function DashboardGrid({ days, index }: DayProps) {
  const { userData, profile, healthConnect } = useAppData();
  const weightKg = useWeightKg();
  const { t, language } = useT();
  const { colors } = useTheme();
  const units = useUnits();
  const usual = useUsual();
  const day = days[index];
  if (!day) return null;
  const pastDay = pastDayOf(days, index);
  const tileStyle = { flexBasis: '47%', flexGrow: 1 } as const;
  const explainOf = (term: TermId): { term: TermId; index: number } => ({ term, index });
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }} testID="dashboard-grid">
      {userData.dashboardTiles.map((tile) => {
        const label = termName(TILE_TERM[tile], t);
        if (tile === 'calories') {
          const calories = caloriesForDay(day, userData, weightKg, profile);
          return (
            <MetricTile
              key={tile}
              style={tileStyle}
              testID="tile-calories"
              label={label}
              value={calories.estimate?.totalKcal ?? null}
              reason={calories.reason}
              unit={t('calories.unit')}
              level={PARITY.calories}
              explain={explainOf('calories')}
              href={pastDay === null ? '/training/calories' : `/training/calories?day=${pastDay}`}
              caption={t('calories.estimate')}
            />
          );
        }
        if (tile === 'steps') {
          const steps = stepsForDay(day, healthConnect.state.steps);
          const fromHc = steps.source === 'healthConnect';
          return (
            <MetricTile
              key={tile}
              style={tileStyle}
              testID="tile-steps"
              label={label}
              value={steps.steps}
              reason={steps.steps === null ? 'no-data' : null}
              level={fromHc ? 'D' : PARITY.steps}
              explain={explainOf('steps')}
              href="/training/steps"
              goal={steps.steps === null || userData.stepsGoal === null || userData.stepsGoal <= 0 ? null : { fraction: steps.steps / userData.stepsGoal, color: colors.metric.loadBright }}
              caption={[
                steps.steps === null || userData.stepsGoal === null || userData.stepsGoal <= 0 ? null : t('home.stepsOfGoal', { percent: Math.round((steps.steps / userData.stepsGoal) * 100), goal: formatNumber(userData.stepsGoal, 0, language) }),
                fromHc ? t('steps.fromHealthConnect') : null,
              ]
                .filter((part): part is string => part !== null)
                .join('. ') || undefined}
            />
          );
        }
        if (tile === 'wearTime') {
          return (
            <MetricTile
              key={tile}
              style={tileStyle}
              testID="tile-wearTime"
              label={label}
              value={day.worn?.value ?? null}
              reason={day.worn === undefined ? 'no-data' : day.worn.reason}
              level={PARITY.wearTime}
              explain={explainOf('wearTime')}
              format={(v) => formatDuration(t, v)}
              href="/band"
            />
          );
        }
        if (tile === 'sleepDebt') {
          return (
            <MetricTile
              key={tile}
              style={tileStyle}
              testID="tile-sleepDebt"
              label={label}
              value={day.sleep.debt.value}
              reason={day.sleep.debt.reason}
              level={PARITY.sleepNeed}
              explain={explainOf('sleepDebt')}
              format={(v) => formatDuration(t, v)}
              href="/sleep/need"
            />
          );
        }
        const slug = slugForTile(tile);
        if (slug === null) return null;
        const spec = METRIC_SPECS[slug];
        const derived = spec.pick(day);
        const temp = slug === 'temp';
        const value = temp && derived.value !== null ? temperatureIn(derived.value, units) : derived.value;
        return (
          <MetricTile
            key={tile}
            style={tileStyle}
            testID={`tile-${tile}`}
            label={label}
            value={value}
            reason={derived.reason}
            unit={unitText(spec.unit, units, t)}
            decimals={spec.decimals}
            level={spec.level}
            explain={explainOf(spec.term)}
            href={vitalRoute(slug)}
            usual={usual(slug, days, index)}
          />
        );
      })}
    </View>
  );
}
