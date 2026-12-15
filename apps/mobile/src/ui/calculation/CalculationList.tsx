import type { CandidateMetric } from '@openhoop/core/calculations';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { CHOICE_NAME, calculationOptions, metricsWithChoice } from '@/data/calculationChoice';
import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { ListGroup, ListRow, type IconTileStyle } from '@/ui/ListGroup';
import { tile } from '@/ui/manage/tiles';
import { spacing, useTheme, type ColorTokens } from '@/ui/theme';

function choiceTile(colors: ColorTokens, metric: CandidateMetric): IconTileStyle {
  switch (metric) {
    case 'readiness':
      return { icon: 'target', color: colors.metric.readinessMid, background: colors.tint.recovery };
    case 'hrv':
      return tile(colors, 'heart', 'plain');
    case 'restingHr':
      return tile(colors, 'pulse', 'plain');
    case 'respiratory':
      return tile(colors, 'lungs', 'plain');
    case 'skinTemp':
      return tile(colors, 'thermometer', 'plain');
    case 'sleepScore':
    case 'stages':
      return tile(colors, 'moon', 'purple');
    case 'maxHr':
    case 'load':
      return tile(colors, 'load', 'load');
  }
}

export function CalculationList(): ReactElement | null {
  const { t } = useT();
  const { colors } = useTheme();
  const { algoChoices } = useAppData();
  const metrics = metricsWithChoice();
  if (metrics.length === 0) return null;
  return (
    <View testID="accuracy-calculations" style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm }}>
        <AppText variant="section">
          {t('calc.list.title')}
        </AppText>
        <AppText variant="label" muted>
          {t('calc.accuracy.action')}
        </AppText>
      </View>
      <ListGroup>
        {metrics.map((metric) => {
          const options = calculationOptions(metric, algoChoices);
          const inUse = options.find((o) => o.active) ?? options[0];
          return (
            <ListRow
              key={metric}
              testID={`accuracy-calculation-${metric}`}
              icon={choiceTile(colors, metric)}
              title={t(CHOICE_NAME[metric])}
              subtitle={t('calc.accuracy.row', { name: t(inUse?.name ?? 'calc.current.name'), count: options.length })}
              href={{ pathname: '/settings/calculation', params: { metric } }}
            />
          );
        })}
      </ListGroup>
    </View>
  );
}
