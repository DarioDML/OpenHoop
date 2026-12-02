import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import type { ContributorStatus } from '@/data/sleepDerived';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { WhyValue } from '@/ui/daily/bits';
import { useExplain, type ExplainTarget } from '@/ui/explain/ExplainProvider';
import { Icon, type IconName } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { levelWord, spokenParts } from '@/ui/levelWord';
import type { ParityLevel } from '@/data/types';
import { useTheme, type ColorTokens } from '@/ui/theme';

const SEGMENTS: readonly ContributorStatus[] = ['poor', 'sufficient', 'optimal'];

export function statusColor(colors: ColorTokens, status: ContributorStatus): string {
  return status === 'optimal' ? colors.positive : status === 'poor' ? colors.warning : colors.textMuted;
}

export function StatusSegments({ status, testID }: { status: ContributorStatus | null; testID?: string }): ReactElement {
  const { colors } = useTheme();
  const { t } = useT();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 3 }} testID={testID}>
      {SEGMENTS.map((segment) => (
        <View key={segment} style={{ width: 28, height: 4, borderRadius: 2, backgroundColor: segment === status ? statusColor(colors, segment) : colors.surface3 }} />
      ))}
      {status === null ? null : (
        <AppText variant="label" color={statusColor(colors, status)} style={{ marginLeft: 3 }} testID={testID === undefined ? undefined : `${testID}-word`}>
          {t(`sleepHome.status.${status}`)}
        </AppText>
      )}
    </View>
  );
}

interface Props {
  icon: IconName;
  label: string;
  hint?: string;
  target: ExplainTarget;
  value: number | null;
  status: ContributorStatus | null;
  pending?: boolean;
  last?: boolean;
  level?: ParityLevel;
  testID: string;
}

export function ContributorRow({ icon, label, hint, target, value, status, pending = false, last = false, level, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const { t } = useT();
  const { detail } = useExplain();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={spokenParts([label, value === null ? null : `${value}%`, hint, status === null ? null : t(`sleepHome.status.${status}`), level === undefined ? null : levelWord(t, level)])}
      disabled={pending}
      onPress={() => detail(target)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 76, paddingVertical: 10, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.border, opacity: pressed ? 0.7 : 1 })}>
      <Icon name={icon} color={colors.purple} size={22} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <AppText variant="name" testID={`${testID}-name`}>
          {label}
        </AppText>
        {hint === undefined ? null : (
          <AppText variant="label" muted testID={`${testID}-hint`}>
            {hint}
          </AppText>
        )}
        <StatusSegments status={status} testID={`${testID}-status`} />
      </View>
      {value !== null ? (
        <Num size={30} unit="%" unitSize={16} testID={`${testID}-value`}>
          {String(value)}
        </Num>
      ) : pending ? (
        <AppText variant="label" muted testID={`${testID}-pending`}>
          {t('sleepHome.loading')}
        </AppText>
      ) : (
        <WhyValue target={target} testID={testID} />
      )}
      <Icon name="chevronRight" size={16} color={colors.textMuted} />
    </Pressable>
  );
}
