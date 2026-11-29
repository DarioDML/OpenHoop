import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import type { CalculationOption } from '@/data/calculationChoice';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { spacing, useTheme } from '@/ui/theme';

interface Props {
  option: CalculationOption;
  onChange: () => void;
}

export function CalculationCard({ option, onChange }: Props): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <Card testID="about-calculation" style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
        <AppText variant="capSmall" muted>
          {t('calc.screen.title')}
        </AppText>
        <Chip label={t('calc.option.inUse')} tone="positive" />
      </View>
      <AppText variant="cardTitle">{t(option.name)}</AppText>
      <AppText variant="label" soft>
        {t(option.line)}
      </AppText>
      {option.basis === null ? null : (
        <AppText variant="caption" muted>
          {t('explain.basedOn', { sources: t(option.basis) })}
        </AppText>
      )}
      <Pressable accessibilityRole="link" onPress={onChange} testID="about-calculation-change" style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <AppText variant="cap" color={colors.link}>
          {t('calc.card.change')}
        </AppText>
      </Pressable>
    </Card>
  );
}
