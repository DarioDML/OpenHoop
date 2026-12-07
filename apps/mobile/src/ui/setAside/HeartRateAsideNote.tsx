import { PLAUSIBLE_HR_MIN_BPM } from '@openhoop/analytics';
import type { SetAsideHeartRateField } from '@openhoop/core';
import type { ReactElement } from 'react';
import { Pressable } from 'react-native';

import { useAppData } from '@/data/context';
import { heartRateAside } from '@/data/setAside';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { spacing } from '@/ui/theme';

import { SetAsideTag } from './SetAsideTag';

interface Props {
  index: number;
  fields: readonly SetAsideHeartRateField[];
  testID: string;
}

export function HeartRateAsideNote({ index, fields, testID }: Props): ReactElement | null {
  const { days, setAside } = useAppData();
  const { t } = useT();
  const explain = useExplain();
  const items = heartRateAside(setAside, days[index]?.day).filter((item) => fields.includes(item.field));
  if (items.length === 0) return null;
  const tag = t('setAside.tagCount', { count: items.length });
  return (
    <Card testID={testID} style={{ gap: spacing.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('explain.whatIs', { name: t('setAside.tag') })}
        onPress={() => explain.about({ term: 'setAside', index, shown: null })}
        testID={`${testID}-about`}
        style={{ minHeight: 44, justifyContent: 'center' }}>
        <SetAsideTag label={tag} />
      </Pressable>
      {items.map((item) => (
        <AppText key={item.field} variant="label" muted testID={`${testID}-${item.field}`}>
          {t(item.value < PLAUSIBLE_HR_MIN_BPM ? 'setAside.heartNote' : 'setAside.heartNoteFast', { field: t(`setAside.field.${item.field}`), value: Math.round(item.value) })}
        </AppText>
      ))}
    </Card>
  );
}
