import type { StageEpochRow } from '@openhoop/core';
import { View } from 'react-native';

import { useT } from '@/i18n/useT';
import { formatClock } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import type { Clamp } from '@/ui/chartScale';
import { Chip } from '@/ui/Chip';
import { LineChart } from '@/ui/LineChart';
import { useTheme, type ColorTokens } from '@/ui/theme';

export interface NightSpan {
  from: number;
  to: number;
  tzOffsetS: number;
}

interface Props {
  title: string;
  data: ReadonlyArray<number | null>;
  band: { low: number; high: number } | null;
  stages: readonly StageEpochRow[];
  span: NightSpan | null;
  reason: string | null;
  note?: string | null;
  formatTick: (value: number) => string;
  emptyLabel: string;
  minSpan: number;
  clamp?: Clamp;
  testID?: string;
}

interface StageRun {
  stage: StageEpochRow['stage'];
  from: number;
  to: number;
}

function stageColor(colors: ColorTokens, stage: StageEpochRow['stage']): string {
  return stage === 'wake' ? colors.stage.awake : colors.stage[stage];
}

function stageRuns(stages: readonly StageEpochRow[], span: NightSpan): StageRun[] {
  const runs: StageRun[] = [];
  const inside = stages.filter((s) => s.t >= span.from && s.t < span.to);
  inside.forEach((epoch, i) => {
    const end = inside[i + 1]?.t ?? Math.min(span.to, epoch.t + 30);
    const last = runs[runs.length - 1];
    if (last !== undefined && last.stage === epoch.stage && last.to === epoch.t) last.to = end;
    else runs.push({ stage: epoch.stage, from: epoch.t, to: end });
  });
  return runs;
}

function StageStrip({ stages, span }: { stages: readonly StageEpochRow[]; span: NightSpan }) {
  const { colors } = useTheme();
  const runs = stageRuns(stages, span);
  if (runs.length === 0) return null;
  const total = span.to - span.from;
  const lead = (runs[0]?.from ?? span.from) - span.from;
  return (
    <View style={{ flexDirection: 'row', height: 8, borderRadius: 2, overflow: 'hidden' }} testID="night-curve-stages" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {lead > 0 ? <View style={{ flex: lead / total }} /> : null}
      {runs.map((run) => (
        <View key={run.from} style={{ flex: (run.to - run.from) / total, backgroundColor: stageColor(colors, run.stage) }} />
      ))}
    </View>
  );
}

export function NightCurveCard({ title, data, band, stages, span, reason, note = null, formatTick, emptyLabel, minSpan, clamp, testID = 'night-curve' }: Props) {
  const { t } = useT();
  return (
    <Card style={{ gap: 12 }} testID={testID}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <AppText variant="cap" muted style={{ flex: 1, minWidth: 0 }}>
          {title}
        </AppText>
        <Chip label={t('vital.curve.new')} tone="info" small />
      </View>
      {reason !== null || span === null ? (
        <AppText variant="label" muted testID={`${testID}-reason`}>
          {reason ?? t('vital.curve.noNight')}
        </AppText>
      ) : (
        <>
          <LineChart testID={`${testID}-chart`} data={data} band={band} formatTick={formatTick} emptyLabel={emptyLabel} minSpan={minSpan} clamp={clamp} />
          <StageStrip stages={stages} span={span} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 40 }}>
            <AppText variant="caption" muted testID={`${testID}-start`}>
              {formatClock(span.from, span.tzOffsetS)}
            </AppText>
            <AppText variant="caption" muted>
              {formatClock(Math.round((span.from + span.to) / 2), span.tzOffsetS)}
            </AppText>
            <AppText variant="caption" muted>
              {formatClock(span.to, span.tzOffsetS)}
            </AppText>
          </View>
        </>
      )}
      {note === null ? null : (
        <AppText variant="caption" muted testID={`${testID}-note`}>
          {note}
        </AppText>
      )}
    </Card>
  );
}
