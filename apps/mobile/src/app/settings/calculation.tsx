import { isCandidateMetric } from '@openhoop/core/calculations';
import { useLocalSearchParams } from 'expo-router';
import type { ReactElement } from 'react';

import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { CalculationScreen } from '@/ui/calculation/CalculationScreen';
import { Screen } from '@/ui/Screen';
import { TopBar } from '@/ui/TopBar';

export default function CalculationRoute(): ReactElement {
  const { t } = useT();
  const { metric } = useLocalSearchParams<{ metric?: string }>();
  if (typeof metric === 'string' && isCandidateMetric(metric)) return <CalculationScreen key={metric} metric={metric} />;
  return (
    <Screen header={<TopBar title={t('calc.screen.title')} />} tint="neutral" testID="calc-unknown">
      <AppText variant="body" soft>
        {t('calc.screen.unknown')}
      </AppText>
    </Screen>
  );
}
