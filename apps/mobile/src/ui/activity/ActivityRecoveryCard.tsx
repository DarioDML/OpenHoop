import type { DayRecord } from '@openhoop/core';
import { useEffect, useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { formatElapsed, type ActivityType } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { activityRecovery, recoveryCard, RECOVERY_CHART_MIN } from '@/data/trainingTrends';
import { TERMS, basisKey, termFull } from '@/data/terms';
import type { HeartRatePoint } from '@/data/types';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { MetricName } from '@/ui/explain/MetricName';
import { NeedRow, RecoveryBullets, RecoveryValues, SheetBox } from '@/ui/load/RecoveryCard';
import { TrendChart } from '@/ui/load/TrendChart';
import { nounKey } from '@/ui/load/trendText';
import { Sheet } from '@/ui/Sheet';
import { spacing, useTheme } from '@/ui/theme';

const AFTER_S = 125;
const STEP_S = 10;
const MARKS = [6, 12] as const;

interface Props {
  days: readonly DayRecord[];
  start: number;
  end: number;
  type: ActivityType | null;
  zoneSeconds: readonly number[];
}

function bpm(value: number): string {
  return String(Math.round(value));
}

export function ActivityRecoveryCard({ days, start, end, type, zoneSeconds }: Props): ReactElement | null {
  const { t } = useT();
  const { colors } = useTheme();
  const { heartRateBetween } = useAppData();
  const [open, setOpen] = useState(false);
  const [after, setAfter] = useState<(number | null)[] | null>(null);
  const reading = activityRecovery(days, { start, end, zoneSeconds });
  const stopT = reading?.kind === 'measured' ? reading.event.stopT : null;
  useEffect(() => {
    if (stopT === null) return;
    let alive = true;
    heartRateBetween(stopT, stopT + AFTER_S, STEP_S).then(
      (points: HeartRatePoint[]) => {
        if (!alive) return;
        const grid: (number | null)[] = Array.from({ length: 13 }, () => null);
        for (const p of points) {
          const k = Math.round((p.t - stopT) / STEP_S);
          if (k >= 0 && k < grid.length) grid[k] = p.hr;
        }
        setAfter(grid);
      },
      () => {
        if (alive) setAfter([]);
      },
    );
    return () => {
      alive = false;
    };
  }, [stopT, heartRateBetween]);
  if (reading === null) return null;
  const noun = t(nounKey(type ?? 'other'));
  const summary = recoveryCard(days, days.length - 1);
  const average = summary.average60;
  const target = { term: 'hrRecovery' as const, index: days.length - 1, shown: null };
  const basis = basisKey(TERMS.hrRecovery, days[days.length - 1]);
  const event = reading.kind === 'measured' ? reading.event : null;
  const at1 = event === null ? null : event.peakHr - event.hrr60;
  const at2 = event === null ? null : event.peakHr - event.hrr120;
  const thisRow =
    event === null
      ? { label: t('hrr.activity.this', { noun }), value: t('hrr.activity.noReading'), sub: t('hrr.activity.movingSheet'), testID: 'detail-hrr-sheet-this' }
      : {
          label: t('hrr.activity.this', { noun }),
          value: t('hrr.bpm', { value: bpm(event.hrr60) }),
          sub: t('hrr.activity.thisSub', { from: bpm(event.peakHr), to: bpm(at1 ?? 0), hrr120: bpm(event.hrr120) }),
          testID: 'detail-hrr-sheet-this',
        };
  const averageRow =
    summary.count >= RECOVERY_CHART_MIN && average !== null
      ? { label: t('hrr.sheet.average'), value: t('hrr.bpm', { value: bpm(average) }), sub: t('hrr.sheet.averageSub', { count: summary.count }), testID: 'detail-hrr-sheet-average' }
      : { label: t('hrr.sheet.average'), value: t('hrr.sheet.averageLater', { min: RECOVERY_CHART_MIN }), sub: t('hrr.sheet.averageLaterSub', { count: summary.count }), testID: 'detail-hrr-sheet-average' };
  return (
    <Card testID="detail-hrr" style={{ gap: spacing.md }}>
      <MetricName target={target} variant="cardTitle" accessibilityLabel={t('hrr.about')} onPress={() => setOpen(true)} testID="detail-hrr-name" />
      {event !== null && at1 !== null && at2 !== null ? (
        <>
          <RecoveryValues peakHr={event.peakHr} hrr60={event.hrr60} hrr120={event.hrr120} testID="detail-hrr" />
          {after !== null && after.some((v) => v !== null) ? (
            <TrendChart
              testID="detail-hrr-chart"
              height={120}
              grid={false}
              marks={MARKS}
              accessibilityLabel={t('hrr.activity.chartLabel', { peak: bpm(event.peakHr), at1: bpm(at1), at2: bpm(at2) })}
              labels={[t('hrr.activity.stop'), t('hrr.activity.min1'), t('hrr.activity.min2')]}
              series={[{ data: after, color: colors.accent }]}
            />
          ) : null}
          <AppText variant="label" soft testID="detail-hrr-note">
            {t('hrr.activity.footnote', { elapsed: formatElapsed(event.stopT - start), average: bpm(average ?? event.hrr60) })}
          </AppText>
        </>
      ) : (
        <>
          <View style={{ gap: spacing.sm, marginTop: -4 }}>
            <AppText variant="title">{t('hrr.activity.moving', { noun })}</AppText>
            <AppText variant="label" soft>
              {t('hrr.activity.movingBody', { noun })}
            </AppText>
          </View>
          <View style={{ paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border }}>
            <NeedRow icon="pause" title={t('hrr.activity.next')} body={t('hrr.activity.nextBody')} />
          </View>
        </>
      )}
      {open ? (
        <Sheet visible onClose={() => setOpen(false)} title={t(TERMS.hrRecovery.name)} subtitle={t(termFull('hrRecovery'))} testID="detail-hrr-sheet">
          <AppText variant="body" soft>
            {t('hrr.sheet.body')}
          </AppText>
          <SheetBox rows={[thisRow, averageRow]} />
          <RecoveryBullets />
          {basis === null ? null : (
            <AppText variant="caption" muted style={{ paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border }} testID="detail-hrr-sheet-basis">
              {t('explain.basedOn', { sources: t(basis) })}
            </AppText>
          )}
        </Sheet>
      ) : null}
    </Card>
  );
}
