import type { ReactElement, ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import type { ParityLevel } from '@/data/types';
import { useT } from '@/i18n/useT';

import { AppText } from './AppText';
import type { UsualView } from './daily/useUsual';
import { useExplain, useMissing, type ExplainTarget } from './explain/ExplainProvider';
import { missingStatus } from './explain/whyText';
import { Icon } from './Icon';
import { levelWord, spokenParts } from './levelWord';
import type { IconTileStyle } from './ListGroup';
import { Num } from './Num';
import { radius, spacing, useTheme } from './theme';
import { UsualBar } from './UsualBar';
import { usualViewText } from './UsualBlock';
import { usualSentence } from './usualText';

interface Props {
  label: string;
  value: string | null;
  unit?: string;
  icon?: IconTileStyle;
  hint?: string | null;
  usual?: UsualView | null;
  line?: string | null;
  trailing?: ReactNode;
  level?: ParityLevel;
  target: ExplainTarget;
  onPress?: () => void;
  divider?: boolean;
  testID: string;
}

/** A row in a list of values: name and number on one line, where it lies, one line of words. The whole row opens how it was made. */
export function MetricRow({ label, value, unit, icon, hint = null, usual = null, line = null, trailing, level, target, onPress, divider = false, testID }: Props): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { detail } = useExplain();
  const missing = useMissing(target);
  const status = value === null ? (missing === null ? t('why.notYet') : missingStatus(t, language, missing, 'compact')) : null;
  const words = value === null ? null : (line ?? (usual === null ? null : usualViewText(t, usual)));
  const spoken = spokenParts([value === null ? label : `${label} ${value}${unit ? ` ${unit}` : ''}`, status, hint, words, level === undefined ? null : levelWord(t, level)]);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      onPress={onPress ?? (() => detail(target))}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.md,
        paddingVertical: 14,
        minHeight: 68,
        borderBottomWidth: divider ? 1 : 0,
        borderBottomColor: colors.border,
        opacity: pressed ? 0.7 : 1,
      })}>
      {icon === undefined ? null : (
        <View style={{ width: 40, height: 40, borderRadius: radius.sm, backgroundColor: icon.background, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon.icon} color={icon.color} size={20} />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.sm }}>
          <AppText variant="name" style={{ flexShrink: 1 }} testID={`${testID}-name`}>
            {label}
          </AppText>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 'auto', flexShrink: 1 }}>
            {value === null ? (
              <AppText variant="bodyStrong" muted testID={`${testID}-why`} style={{ flexShrink: 1, textAlign: 'right' }}>
                {status}
              </AppText>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3, flexShrink: 1 }}>
                <Num size={24} adjustsFontSizeToFit testID={`${testID}-value`} style={{ flexShrink: 1 }}>
                  {value}
                </Num>
                {unit ? (
                  <Num size={14} weight="medium" color={colors.textMuted} testID={`${testID}-unit`}>
                    {unit}
                  </Num>
                ) : null}
              </View>
            )}
            <Icon name="chevronRight" size={16} color={colors.textMuted} />
          </View>
        </View>
        {hint === null ? null : (
          <AppText variant="label" muted testID={`${testID}-hint`}>
            {hint}
          </AppText>
        )}
        {value !== null && usual !== null && usual.range !== null && usual.limits !== null && usual.status !== null ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <View style={{ flex: 1 }}>
              <UsualBar value={usual.value} usual={usual.range} accessibilityLabel={usualSentence(t, usual.status, usual.limits)} testID={`${testID}-bar`} />
            </View>
            {trailing}
          </View>
        ) : trailing === undefined ? null : (
          <View style={{ alignItems: 'flex-end' }}>{trailing}</View>
        )}
        {words === null ? null : (
          <AppText variant="label" soft testID={`${testID}-line`}>
            {words}
          </AppText>
        )}
      </View>
    </Pressable>
  );
}
