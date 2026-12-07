import type { ReactElement } from 'react';
import { View } from 'react-native';

import type { DayRecord } from '@openhoop/core';

import { enoughForReport, formatWeekday, loadTargetBand, mergeSteps, periodStats, periodWindows } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { formatHm, formatMinutes } from '@/data/dailyDerived';
import { balancePoints, balanceShade, bedtimePoints, bedtimeSpread, averageConsistency, clockFromNoon, weekVerdict, type WeekVerdict } from '@/data/periodReport';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { termName, type TermId } from '@/data/terms';
import type { Language } from '@/data/types';
import { planWeek } from '@/data/weeklyPlan';
import { countKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS } from '@/lib/dates';
import { formatDuration, formatNumber, formatShortDay } from '@/lib/format';
import { formatLoad, LOAD_DISPLAY_MAX, toDisplayLoad } from '@/lib/loadDisplay';

import { AppText } from '../AppText';
import { Card } from '../Card';
import { hourDomain } from '../chartScale';
import { GridTile, StatGrid } from '../StatGrid';
import { readinessColor, spacing, useTheme } from '../theme';
import { formatDayRange } from './goals';
import { ChangeRows, LoadDaysCard, tooFewText } from './reportParts';
import { SetAsideDays } from './SetAsideDays';
import { ReportShareSheet } from './ReportShareSheet';
import { ScatterChart } from './ScatterChart';

export function verdictText(t: TFunction, verdict: WeekVerdict, language: Language): string {
  if (verdict.kind === 'oneOver') return t('plan.verdict.oneOver', { day: formatWeekday(verdict.day, language, 'long') });
  if (verdict.kind === 'manyOver') return t('plan.verdict.manyOver', { count: verdict.count });
  return t(`plan.verdict.${verdict.kind}`);
}

export function avgLabel(t: TFunction, term: TermId): string {
  return t('plan.report.avg', { name: termName(term, t, true) });
}

export interface ReportBodyProps {
  days: readonly DayRecord[];
  sharing: boolean;
  onCloseShare: () => void;
}

export function introText(t: TFunction, language: Language, length: 7 | 30, count: number, current: boolean, end: string): string {
  const scope = length === 7 ? 'weekly' : 'monthly';
  if (current) return t(countKey(count, `plan.${scope}.introOne`, `plan.${scope}.intro`), { count });
  return t(countKey(count, `plan.${scope}.introPastOne`, `plan.${scope}.introPast`), { count, date: formatShortDay(end, language) });
}

export function spanText(t: TFunction, count: number, current: boolean, range: string): string {
  return t(current ? 'plan.report.span' : 'plan.report.spanPast', { count, range });
}

interface Props extends ReportBodyProps {
  today: string;
  thisWeek: boolean;
}

export function WeeklyReportBody({ days, today, thisWeek, sharing, onCloseShare }: Props): ReactElement | null {
  const { userData, strength, activities, healthConnect, cycle } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const first = days[0];
  const last = days[days.length - 1];
  if (first === undefined || last === undefined) return null;

  const { current, previous } = periodWindows(days, 7);
  const cur = periodStats(current);
  const prev = periodStats(previous);
  const enough = enoughForReport(current);
  const comparable = enoughForReport(previous);
  const band = loadTargetsHidden(userData.pregnancyPrefs, cycle) ? null : loadTargetBand(days);
  const points = balancePoints(current, band);
  const verdict = verdictText(t, weekVerdict(points, cur, comparable ? prev : null, band), language);
  const range = formatDayRange(current[0]?.day ?? first.day, last.day, language);
  const fmt = (v: number, d: number): string => formatNumber(v, d, language);

  const beds = bedtimePoints(current);
  const bedValues = beds.map((b) => b.minutesFromNoon);
  const bedDomain = hourDomain(bedValues);
  const bedMin = bedDomain?.min ?? 0;
  const bedMax = bedDomain?.max ?? 1;
  const spread = bedtimeSpread(beds);
  const consistency = averageConsistency(current);
  const position = new Map(current.map((d, i) => [d.day, i]));

  const plan = userData.weeklyPlan;
  const now = new Date();
  const week =
    plan !== null && plan.goals.length > 0
      ? planWeek(plan, { days, sessions: strength.sessions, activities, steps: mergeSteps(days, healthConnect.state.steps), logs: userData, today, nowS: Math.floor(now.getTime() / 1000), tzOffsetS: deviceTzOffsetS(now), closed: !thisWeek })
      : null;
  const weekCaption = thisWeek ? t('plan.report.weekSoFar') : t('plan.report.thatWeek');

  const readiness = cur.readiness === null ? null : fmt(cur.readiness, 0);
  const load = cur.load === null ? null : formatLoad(cur.load, language);
  const sleep = cur.sleepH === null ? null : formatHm(cur.sleepH * 3600);
  const missing = t('plan.report.notMeasured');
  const labels = { readiness: avgLabel(t, 'readiness'), load: avgLabel(t, 'load'), sleep: avgLabel(t, 'asleep') };

  return (
    <View style={{ gap: spacing.md }} testID="weekly-report">
      {enough ? (
        <View style={{ gap: spacing.sm }}>
          <AppText variant="label" soft testID="report-verdict-cap">
            {spanText(t, current.length, thisWeek, range)}
          </AppText>
          <AppText variant="h2" accessibilityRole="header" testID="report-verdict">
            {verdict}
          </AppText>
        </View>
      ) : (
        <AppText variant="lead" soft>
          {introText(t, language, 7, current.length, thisWeek, last.day)}
        </AppText>
      )}
      {!enough ? (
        <Card testID="report-few">
          <AppText variant="body" muted>
            {tooFewText(t, current.length)}
          </AppText>
        </Card>
      ) : (
        <>
          <Card testID="report-balance">
            <AppText variant="cardTitle">
              {t('plan.chart.balance')}
            </AppText>
            <ScatterChart
              points={points.map((p) => ({ x: toDisplayLoad(p.load), y: p.readiness, color: readinessColor(colors, p.readiness) }))}
              xDomain={{ min: 0, max: LOAD_DISPLAY_MAX }}
              yDomain={{ min: 0, max: 100 }}
              shade={band === null ? null : balanceShade(band).map((point) => ({ ...point, x: toDisplayLoad(point.x) }))}
              shadeLabel={t('plan.chart.inBalance')}
              xLabel={t('plan.chart.loadAxis')}
              yLabel={t('plan.chart.readinessAxis')}
              emptyLabel={t('plan.chart.noBalance')}
              accessibilityLabel={verdict}
              testID="report-balance-chart"
            />
            <AppText variant="caption" muted>
              {band === null ? t('plan.chart.balanceNoBand') : t('plan.chart.balanceNote')}
            </AppText>
          </Card>
          <Card testID="report-bedtimes">
            <AppText variant="cardTitle">
              {t('plan.chart.consistency')}
            </AppText>
            <ScatterChart
              points={beds.map((b) => ({ x: position.get(b.day) ?? 0, y: b.minutesFromNoon, color: colors.purple }))}
              xDomain={{ min: -0.5, max: Math.max(1, current.length) - 0.5 }}
              yDomain={{ min: bedMin, max: bedMax }}
              invertY
              yTicks={bedDomain === null ? null : { top: formatMinutes(clockFromNoon(bedDomain.min)), bottom: formatMinutes(clockFromNoon(bedDomain.max)) }}
              xLabel={t('plan.chart.dayAxis')}
              yLabel={t('plan.chart.bedtimeAxis')}
              emptyLabel={t('plan.chart.noSleep')}
              accessibilityLabel={spread === null ? t('plan.chart.noSleep') : t('plan.chart.spread', { time: formatDuration(t, spread * 60) })}
            />
            {spread !== null ? (
              <AppText variant="caption" muted testID="report-spread">
                {t('plan.chart.spread', { time: formatDuration(t, spread * 60) })}
                {consistency !== null ? ` ${t('plan.chart.consistencyValue', { value: Math.round(consistency) })}` : ''}
              </AppText>
            ) : null}
          </Card>
          <StatGrid>
            <GridTile label={labels.readiness} value={readiness} unit="%" missing={missing} testID="report-readiness" />
            <GridTile label={labels.load} value={load} missing={missing} testID="report-load" />
            <GridTile label={labels.sleep} value={sleep} missing={missing} testID="report-sleep" />
            {week !== null ? (
              <GridTile label={t('plan.report.planTile')} value={`${week.met}/${week.goals.length}`} chip={{ label: t('plan.report.goalsHit'), tone: 'neutral' }} caption={weekCaption} testID="report-plan" />
            ) : (
              <GridTile
                label={t('plan.report.planTile')}
                value={null}
                missing={t('plan.report.noPlan')}
                caption={weekCaption}
                href={plan === null ? '/week/setup' : undefined}
                testID="report-plan"
              />
            )}
          </StatGrid>
          <ChangeRows current={cur} previous={prev} comparable={comparable} previousCount={previous.length} />
          <LoadDaysCard stats={cur} total={current.length} />
        </>
      )}
      <SetAsideDays days={current} />
      <AppText variant="caption" muted>
        {t('plan.report.note')}
      </AppText>
      {enough ? (
        <ReportShareSheet
          visible={sharing}
          onClose={onCloseShare}
          title={t('plan.weekly.title')}
          range={range}
          headline={verdict}
          fileName="openhoop-week.png"
          testID="report-share-sheet"
          stats={[
            { label: labels.readiness, value: readiness ?? missing, unit: readiness === null ? undefined : '%' },
            { label: labels.load, value: load ?? missing },
            { label: labels.sleep, value: sleep ?? missing },
            ...(week !== null ? [{ label: `${t('plan.report.planTile')} · ${weekCaption}`, value: `${week.met}/${week.goals.length}` }] : []),
          ]}
        />
      ) : null}
    </View>
  );
}
