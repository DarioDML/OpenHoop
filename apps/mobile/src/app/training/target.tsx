import { LOAD_MIN_VALID_MINUTES } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { loadTargetBand, targetAdvice } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { rangeStatus } from '@/data/derived';
import { indexOfDay } from '@/data/dailyDerived';
import { MAX_ESTIMATE_MIN, minutesToLoad, roundMinutes } from '@/data/loadDerived';
import { termName } from '@/data/terms';
import type { RangeKey } from '@/data/viewRange';
import { useViewRange } from '@/data/ViewRangeProvider';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { formatLoad } from '@/lib/loadDisplay';
import { NoDataScreen } from '@/ui/activity/parts';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import type { ExplainTarget } from '@/ui/explain/ExplainProvider';
import { MetricName } from '@/ui/explain/MetricName';
import { LevelNote } from '@/ui/LevelNote';
import { BuzzSwitches } from '@/ui/load/BuzzSwitches';
import { LoadRing } from '@/ui/load/LoadRing';
import { useHidden } from '@/ui/HiddenMark';
import { pastAdviceText } from '@/ui/load/ReadyCard';
import { TargetPill } from '@/ui/load/TargetPill';
import { useLoadToday } from '@/ui/load/useLoadToday';
import { Num } from '@/ui/Num';
import { PARITY } from '@/ui/parity';
import { RangeBar } from '@/ui/range/RangeBar';
import { Screen } from '@/ui/Screen';
import { radius, spacing, useTheme } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

interface CountedRow {
  term: 'loadMaxHr' | 'loadDose' | 'validMinutes';
  value: string;
  sub: string | null;
  testID: string;
}

function CountedCard({ day, index, isToday }: { day: DayRecord; index: number; isToday: boolean }): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const none = t(isToday ? 'training.target.counted.none' : 'training.target.counted.noneDay');
  const fmt = (v: number): string => formatNumber(v, 0, language);
  const maxHr = day.loadMaxHr?.value ?? null;
  const dose = day.loadDose?.value ?? null;
  const valid = day.loadValidMinutes ?? null;
  const rows: CountedRow[] = [
    { term: 'loadMaxHr', value: maxHr === null ? none : `${fmt(maxHr)} ${t('unit.bpm')}`, sub: null, testID: 'counted-max-hr' },
    { term: 'loadDose', value: dose === null ? none : fmt(dose), sub: t('training.target.counted.doseSub'), testID: 'counted-dose' },
    { term: 'validMinutes', value: valid === null ? none : t('training.target.counted.minutes', { value: fmt(valid) }), sub: t('training.target.counted.validSub', { min: LOAD_MIN_VALID_MINUTES }), testID: 'counted-valid' },
  ];
  return (
    <Card testID="target-counted">
      <AppText variant="cardTitle">{isToday ? t('training.target.counted.title') : t('training.target.counted.titleDay')}</AppText>
      <AppText variant="body" muted>
        {isToday ? t('training.target.counted.body') : t('training.target.counted.bodyDay')}
      </AppText>
      <View>
        {rows.map((row, i) => (
          <View key={row.testID} testID={row.testID} style={[{ gap: 4, paddingVertical: spacing.md }, i > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
              <View style={{ flexShrink: 1 }}>
                <MetricName target={{ term: row.term, index, shown: null, href: null }} variant="label" testID={`${row.testID}-name`} />
              </View>
              <AppText variant="bodyStrong" numeric testID={`${row.testID}-value`}>
                {row.value}
              </AppText>
            </View>
            {row.sub !== null ? (
              <AppText variant="caption" muted>
                {row.sub}
              </AppText>
            ) : null}
          </View>
        ))}
      </View>
    </Card>
  );
}

const RANGES: readonly RangeKey[] = ['day'];

export default function LoadTargetScreen() {
  const { days } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const { day, isLatest } = useViewRange({ ranges: RANGES, defaultRange: 'day' });
  const dayIndex = indexOfDay(days, day);
  const today = useLoadToday(dayIndex === -1 ? days.length : dayIndex);
  const loadHidden = useHidden()('load');
  if (today === null) return <NoDataScreen title={t('loadx.target.screen')} />;

  const calendarToday = today.isToday;
  const latest = isLatest;
  const band = today.targetsHidden ? null : loadTargetBand(days.slice(0, today.index + 1));
  const status = rangeStatus(today.day.load.value, band);
  const advice = targetAdvice(today.readiness);
  const fmt = (v: number): string => formatLoad(v, language);
  const view = today.view;
  const percent = view?.progress === null || view === null ? null : Math.round(view.progress * 100);
  const caption = today.live ? t('loadTarget.ring.live') : today.soFar ? t('loadTarget.ring.soFar') : calendarToday ? t('loadx.target.today') : termName('load', t);
  const explainTarget: ExplainTarget = { term: 'loadTarget', index: today.index, shown: view === null ? null : { value: `${fmt(view.aim.low)}–${fmt(view.aim.high)}`, unit: null, reason: null }, href: null };
  const minutes = calendarToday && view !== null && view.status === 'below' && today.value !== null ? minutesToLoad(today.value, view.aim.low, today.trainingHr, today.ref) : null;

  const progressText = today.targetsHidden
    ? t('loadTarget.hidden.body')
    : view === null
      ? t('loadScreen.advice.calibrating')
      : !calendarToday
        ? pastAdviceText(t, language, today)
        : view.status === null
          ? t('loadScreen.advice.noLoad')
          : view.status === 'above'
            ? t('loadTarget.above', { low: fmt(view.aim.low), high: fmt(view.aim.high) })
            : view.status === 'within'
              ? t('loadTarget.reached', { low: fmt(view.aim.low), high: fmt(view.aim.high) })
              : minutes === null
                ? t('loadScreen.advice.noEstimate', { low: fmt(view.aim.low), high: fmt(view.aim.high) })
                : minutes > MAX_ESTIMATE_MIN
                  ? t('loadTarget.estimateFar', { hours: MAX_ESTIMATE_MIN / 60 })
                  : t('loadTarget.estimate', { minutes: roundMinutes(minutes) });

  return (
    <Screen
      tint="load"
      header={
        <>
          <TopBar title={t('loadx.target.screen')} />
          <RangeBar ranges={RANGES} defaultRange="day" />
          <View style={{ alignItems: 'center', gap: 14 }}>
            <LoadRing testID="target-ring" value={today.value} aim={today.aim} caption={caption} reason={today.reason} numberSize={100} hidden={loadHidden} />
            <TargetPill view={view} hidden={today.targetsHidden} past={!calendarToday} testID="target-pill" />
          </View>
        </>
      }>
      <Card testID="target-progress" style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm }}>
          <MetricName target={explainTarget} label={termName('loadTarget', t)} variant="cardTitle" testID="target-progress-name" />
          {percent !== null ? (
            <Num size={22} testID="target-progress-percent">
              {`${percent}%`}
            </Num>
          ) : null}
        </View>
        <AppText variant="caption" muted testID="target-progress-caption">
          {t('loadTarget.progress.title')}
        </AppText>
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={percent === null || view === null ? progressText : t('loadTarget.progress.a11y', { percent, low: fmt(view.aim.low) })}
          style={{ height: 12, borderRadius: radius.pill, backgroundColor: colors.surface3, overflow: 'hidden' }}>
          {percent !== null && percent > 0 ? <View style={{ width: `${percent}%`, height: 12, borderRadius: radius.pill, backgroundColor: colors.accent }} /> : null}
        </View>
        <AppText variant="label" muted testID="target-estimate">
          {progressText}
        </AppText>
        {minutes !== null ? (
          <AppText variant="caption" muted testID="target-basis">
            {t('loadTarget.basis', { hr: Math.round(today.trainingHr) })}
          </AppText>
        ) : null}
      </Card>

      {latest ? <BuzzSwitches today={today} /> : null}

      <CountedCard day={today.day} index={today.index} isToday={calendarToday} />

      <Card>
        <AppText variant="cardTitle">{t('loadx.target.how.title')}</AppText>
        <AppText variant="body" muted>
          {t('loadx.target.how.body')}
        </AppText>
        {band ? (
          <>
            <AppText variant="body" soft testID="target-usual">
              {t('loadx.target.usual', { low: fmt(band.low), high: fmt(band.high) })}
            </AppText>
            {status ? <Chip tone={status === 'within' ? 'positive' : 'info'} label={t(`range.${status}`, { low: fmt(band.low), high: fmt(band.high) })} /> : null}
          </>
        ) : today.targetsHidden ? (
          <AppText variant="label" muted testID="target-hidden">
            {t('loadTarget.hidden.body')}
          </AppText>
        ) : (
          <Chip tone="warning" label={t('range.calibrating')} />
        )}
      </Card>

      <Card>
        <AppText variant="cardTitle">{calendarToday ? t('loadx.target.advice.title') : t('training.target.advice.titleDay')}</AppText>
        <AppText variant="body" muted testID="target-advice">
          {calendarToday
            ? t(`loadx.target.advice.${advice}`)
            : today.readiness === null
              ? t('training.target.advice.dayUnknown')
              : t('training.target.advice.dayReadiness', { value: Math.round(today.readiness) })}
        </AppText>
        {view !== null ? (
          <AppText variant="bodyStrong" testID="target-today">
            {t(calendarToday ? 'loadTarget.today' : 'training.target.dayRange', { low: fmt(view.aim.low), high: fmt(view.aim.high) })}
          </AppText>
        ) : null}
      </Card>

      {latest ? (
        <Card testID="target-live">
          <AppText variant="cardTitle">{t('loadx.target.liveTitle')}</AppText>
          <AppText variant="body" muted>
            {t('loadx.target.live')}
          </AppText>
          <Button label={t('home.startActivity')} variant="secondary" icon="play" onPress={() => router.push('/activity/start')} testID="target-start" />
        </Card>
      ) : null}

      <LevelNote level={PARITY.load} text={t('loadTarget.levelNote')} target={{ term: 'loadTarget', index: dayIndex === -1 ? days.length - 1 : dayIndex, shown: null }} title={t('made.row.one')} testID="target-level" />
    </Screen>
  );
}
