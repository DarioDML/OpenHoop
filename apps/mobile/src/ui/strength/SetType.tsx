import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { SET_PHASES, type SetPhase } from '@/data/strength';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { Sheet } from '@/ui/Sheet';
import { radius, spacing, useTheme, type ColorTokens } from '@/ui/theme';

export function phaseColors(colors: ColorTokens, phase: SetPhase): { fg: string; bg: string } {
  switch (phase) {
    case 'warmup':
      return { fg: colors.warning, bg: colors.warningSoft };
    case 'dropset':
      return { fg: colors.purple, bg: colors.purpleSoft };
    case 'cooldown':
      return { fg: colors.info, bg: colors.infoSoft };
    default:
      return { fg: colors.text, bg: colors.surfaceAlt };
  }
}

interface MarkProps {
  phase: SetPhase;
  n: number;
  size?: number;
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  testID?: string;
}

/** The square in front of a set: W, D or C for warm-up, drop and cool-down, the set number for a working set. */
export function SetTypeMark({ phase, n, size = 36, label, onPress, disabled = false, testID }: MarkProps) {
  const { t } = useT();
  const { colors } = useTheme();
  const { fg, bg } = phaseColors(colors, phase);
  const text = phase === 'main' ? `${n}` : t(`strength.phase.badge.${phase}`);
  const face = (
    <View style={{ width: size, height: size, borderRadius: 10, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Num size={Math.round(size * 0.53)} color={fg}>
        {text}
      </Num>
    </View>
  );
  if (onPress === undefined) {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={label} testID={testID}>
        {face}
      </View>
    );
  }
  const slop = Math.max(0, Math.ceil((44 - size) / 2));
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={slop}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      {face}
    </Pressable>
  );
}

export function SetTypeLegend({ note = false, testID }: { note?: boolean; testID?: string }) {
  const { t } = useT();
  return (
    <View style={{ gap: spacing.sm }} testID={testID}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 10 }}>
        {SET_PHASES.map((phase) => (
          <View key={phase} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <SetTypeMark phase={phase} n={1} size={26} label={t(`strength.phase.long.${phase}`)} />
            <AppText variant="label" style={{ flexShrink: 1 }}>
              {t(`strength.phase.${phase}`)}
            </AppText>
          </View>
        ))}
      </View>
      {note ? (
        <AppText variant="label" muted testID={testID === undefined ? undefined : `${testID}-note`}>
          {t('strength.phase.legendNote')}
        </AppText>
      ) : null}
    </View>
  );
}

export interface SetTypeImpact {
  set: { reps: number; weightKg: number; phase?: SetPhase };
  exerciseName: string;
  volumeText: (kg: number) => string;
  deltaKg: (to: SetPhase) => number;
}

interface SheetProps {
  visible: boolean;
  context: string;
  current: SetPhase;
  impact?: SetTypeImpact;
  onSave: (phase: SetPhase) => void;
  onClose: () => void;
}

export function SetTypeSheet({ visible, context, current, impact, onSave, onClose }: SheetProps) {
  const { t } = useT();
  const { colors } = useTheme();
  const [picked, setPicked] = useState<SetPhase>(current);
  useEffect(() => {
    if (visible) setPicked(current);
  }, [visible, current]);
  const delta = impact === undefined || picked === current ? 0 : impact.deltaKg(picked);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('strength.phase.label')}
      subtitle={context}
      testID="set-type-sheet"
      footer={
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <Button label={t('strength.setType.cancel')} variant="secondary" onPress={onClose} style={{ flex: 1 }} testID="set-type-cancel" />
          <Button label={t('strength.setType.save')} onPress={() => onSave(picked)} style={{ flex: 1 }} testID="set-type-save" />
        </View>
      }>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('strength.phase.label')} style={{ gap: spacing.sm }}>
        {SET_PHASES.map((phase) => {
          const selected = picked === phase;
          return (
            <Pressable
              key={phase}
              testID={`set-type-option-${phase}`}
              accessibilityRole="radio"
              accessibilityState={{ selected, checked: selected }}
              accessibilityLabel={`${t(`strength.phase.long.${phase}`)}. ${t(`strength.phase.about.${phase}`)}`}
              onPress={() => setPicked(phase)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: spacing.md,
                minHeight: 64,
                padding: 14,
                borderRadius: radius.lg,
                borderWidth: 2,
                borderColor: selected ? colors.accent : 'transparent',
                backgroundColor: colors.surfaceAlt,
                opacity: pressed ? 0.8 : 1,
              })}>
              <View
                style={{
                  width: 22,
                  height: 22,
                  marginTop: 2,
                  borderRadius: radius.pill,
                  borderWidth: 2,
                  borderColor: selected ? colors.accent : colors.textMuted,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                {selected ? <View style={{ width: 10, height: 10, borderRadius: radius.pill, backgroundColor: colors.accent }} /> : null}
              </View>
              <SetTypeMark phase={phase} n={1} size={30} label={t(`strength.phase.long.${phase}`)} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <AppText variant="bodyStrong">{t(`strength.phase.long.${phase}`)}</AppText>
                <AppText variant="label" muted>
                  {t(`strength.phase.about.${phase}`)}
                </AppText>
              </View>
            </Pressable>
          );
        })}
      </View>
      {impact !== undefined && delta !== 0 ? (
        <View testID="set-type-impact" style={{ flexDirection: 'row', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.infoSoft }}>
          <Icon name="info" color={colors.info} size={22} />
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <AppText variant="bodyStrong" color={colors.info}>
              {t(delta < 0 ? 'strength.setType.down' : 'strength.setType.up', { volume: impact.volumeText(Math.abs(delta)) })}
            </AppText>
            <AppText variant="label" color={colors.textSoft}>
              {t(delta < 0 ? 'strength.setType.downBody' : 'strength.setType.upBody', {
                from: t(`strength.phase.inline.${current}`),
                to: t(`strength.phase.inline.${picked}`),
                name: impact.exerciseName,
              })}
            </AppText>
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}
