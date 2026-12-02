import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import type { LoadTargetView } from '@/data/loadDerived';
import type { TFunction } from '@/i18n/useT';
import { useT } from '@/i18n/useT';
import { displayLoadRange, toDisplayLoad } from '@/lib/loadDisplay';
import { AppText } from '@/ui/AppText';
import { Icon } from '@/ui/Icon';
import { radius, spacing, useTheme } from '@/ui/theme';

export function targetPillText(t: TFunction, view: LoadTargetView | null, hidden = false, past = false): string {
  if (hidden) return t('loadTarget.hidden.pill');
  if (view === null) return t('loadScreen.pill.calibrating');
  const { low, high } = displayLoadRange(view.aim.low, view.aim.high);
  if (view.status === 'above') return t('loadScreen.pill.above', { low, high });
  if (view.status === 'within') return t('loadScreen.pill.within', { low, high });
  if (!past && view.status === 'below' && view.toGo !== null) return t('loadScreen.pill.toGo', { low, high, toGo: Math.max(1, low - toDisplayLoad(view.aim.low - view.toGo)) });
  return t('loadScreen.pill.range', { low, high });
}

interface Props {
  view: LoadTargetView | null;
  hidden?: boolean;
  past?: boolean;
  marker?: boolean;
  onPress?: () => void;
  testID?: string;
}

export function TargetPill({ view, hidden = false, past = false, marker = false, onPress, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const { t } = useT();
  const text = targetPillText(t, view, hidden, past);
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}>
      {marker && view !== null ? <View style={{ width: 16, height: 3, borderRadius: radius.pill, backgroundColor: colors.metric.loadBright }} /> : null}
      <AppText variant={marker ? 'name' : 'label'} color={marker ? colors.text : colors.textSoft} style={{ textAlign: 'center', flexShrink: 1 }} testID={testID === undefined ? undefined : `${testID}-text`}>
        {text}
      </AppText>
      {onPress === undefined ? null : <Icon name="chevronRight" size={16} color={colors.textMuted} />}
    </View>
  );
  if (onPress === undefined) return <View testID={testID}>{body}</View>;
  return (
    <Pressable testID={testID} accessibilityRole="link" accessibilityLabel={text} onPress={onPress} hitSlop={8} style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
      {body}
    </Pressable>
  );
}
