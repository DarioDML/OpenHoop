import type { ReactElement } from 'react';
import { View } from 'react-native';

import { remaining } from '@/data/progress';
import { useT, type TFunction } from '@/i18n/useT';

import { AppText } from './AppText';
import type { UsualView } from './daily/useUsual';
import { ProgressDots } from './explain/ProgressDots';
import { UsualBar } from './UsualBar';
import { learningLine, usualLine, usualSentence } from './usualText';

interface Props {
  view: UsualView;
  unit: string;
  surface?: string;
  testID?: string;
}

export function usualViewText(t: TFunction, view: UsualView): string {
  if (view.limits !== null && view.status !== null) {
    const line = usualLine(t, view.status, view.limits, view.coverage);
    return view.change === null ? line : `${view.change}. ${line}`;
  }
  if (view.learning !== null) return learningLine(t, remaining(view.learning));
  return t('usual.none');
}

/** Where a value lies next to the wearer's own usual: the bar with one line, or the nights still needed. */
export function UsualBlock({ view, unit, surface, testID }: Props): ReactElement {
  const { t } = useT();
  return (
    <View style={{ gap: 6 }} testID={testID}>
      {view.range !== null && view.limits !== null && view.status !== null ? (
        <UsualBar
          value={view.value}
          usual={view.range}
          accessibilityLabel={`${usualSentence(t, view.status, view.limits)} ${unit}`.trim()}
          surface={surface}
          testID={testID === undefined ? undefined : `${testID}-bar`}
        />
      ) : view.learning !== null ? (
        <ProgressDots progress={view.learning} testID={testID === undefined ? undefined : `${testID}-dots`} />
      ) : null}
      <AppText variant="label" muted testID={testID === undefined ? undefined : `${testID}-line`}>
        {usualViewText(t, view)}
      </AppText>
    </View>
  );
}
