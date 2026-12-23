import type { SetPatch, StrengthSet } from '@openhoop/core';
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { STRENGTH_LIMITS, stepDraftValue, validateSetDraft, weightInputText, type ExerciseRef, type SetField } from '@/data/strength';
import { useT } from '@/i18n/useT';
import { refused } from '@/lib/refusal';
import { weightIn } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Pill } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { Sheet } from '@/ui/Sheet';
import { NumberStepper } from '@/ui/strength/NumberStepper';
import { ExercisePicker, useStrengthLabels } from '@/ui/strength/parts';
import { radius, spacing, useTheme } from '@/ui/theme';

interface Props {
  set: StrengthSet;
  n: number;
  exercises: readonly ExerciseRef[];
  onSave: (patch: SetPatch) => void;
  onDelete: () => void;
  onClose: () => void;
}

export function SetEditSheet({ set, n, exercises, onSave, onDelete, onClose }: Props): ReactElement {
  const { t } = useT();
  const labels = useStrengthLabels();
  const [reps, setReps] = useState(`${set.reps}`);
  const [weight, setWeight] = useState(weightInputText(set.weightKg, labels.units));
  const [exercise, setExercise] = useState<ExerciseRef>({ key: set.exerciseKey, name: labels.nameOf(set.exerciseKey, set.exerciseName), muscle: set.muscle, custom: false });
  const [picking, setPicking] = useState(false);
  const [invalid, setInvalid] = useState<SetField[]>([]);
  const weightStep = labels.units === 'imperial' ? 5 : 2.5;
  const weightLimits = { min: 0, max: Math.floor(weightIn(STRENGTH_LIMITS.weightKg.max, labels.units)) };
  const choices = exercises.some((e) => e.key === exercise.key) ? exercises : [exercise, ...exercises];

  const save = (): void => {
    const result = validateSetDraft({ reps, weight, rpe: set.rpe === null ? '' : `${set.rpe}` }, labels.units, set.weightKg);
    if (!result.ok) {
      refused();
      setInvalid(result.invalid);
      return;
    }
    const moved = exercise.key === set.exerciseKey ? {} : { exerciseKey: exercise.key, exerciseName: exercise.name, muscle: exercise.muscle };
    onSave({ reps: result.value.reps, weightKg: result.value.weightKg, ...moved });
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title={t('strength.set.edit', { n })}
      subtitle={set.source === 'band' ? t('strength.set.band') : undefined}
      testID="set-edit-sheet"
      footer={
        <View testID="set-edit-actions" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
          <Button label={t('strength.set.delete')} variant="outlineDanger" onPress={onDelete} style={{ flexGrow: 1 }} testID="set-edit-delete" />
          <Button label={t('strength.set.save')} onPress={save} style={{ flexGrow: 1 }} testID="set-edit-save" />
        </View>
      }>
      <View style={{ gap: spacing.sm }}>
        <AppText variant="label" muted>
          {t('strength.set.exercise')}
        </AppText>
        <View testID="set-edit-exercises" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {choices.map((choice) => (
            <Pill key={choice.key} label={choice.name} selected={choice.key === exercise.key} onPress={() => setExercise(choice)} testID={`set-edit-exercise-${choice.key}`} />
          ))}
          <Pill label={t('strength.set.otherExercise')} selected={false} onPress={() => setPicking((open) => !open)} testID="set-edit-other" />
        </View>
        {picking ? (
          <ExercisePicker
            onPick={(picked) => {
              setExercise(picked);
              setPicking(false);
            }}
            onClose={() => setPicking(false)}
          />
        ) : null}
      </View>
      <View testID="set-edit-values" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, alignItems: 'center' }}>
        <NumberStepper
          value={reps}
          onChangeText={setReps}
          onStep={(direction) => setReps(stepDraftValue(reps, direction, STRENGTH_LIMITS.reps, 0))}
          label={t('strength.live.reps')}
          lessLabel={t('strength.live.lessReps')}
          moreLabel={t('strength.live.moreReps')}
          error={invalid.includes('reps')}
          testID="set-edit-reps"
        />
        <NumberStepper
          value={weight}
          onChangeText={setWeight}
          onStep={(direction) => setWeight(stepDraftValue(weight, direction * weightStep, weightLimits, 2))}
          label={`${t('strength.live.weight')} (${labels.unit})`}
          lessLabel={t('strength.live.lessWeight')}
          moreLabel={t('strength.live.moreWeight')}
          decimal
          error={invalid.includes('weight')}
          testID="set-edit-weight"
        />
      </View>
    </Sheet>
  );
}

export function BandMark({ id, low }: { id: number; low: boolean }): ReactElement {
  const { colors } = useTheme();
  const { t } = useT();
  const tint = low ? colors.textMuted : colors.accent;
  return (
    <View
      testID={`set-band-${id}`}
      accessible
      accessibilityLabel={t(low ? 'strength.set.bandLow' : 'strength.set.band')}
      style={{ width: 28, height: 28, borderRadius: radius.pill, borderWidth: 1.5, borderStyle: low ? 'dashed' : 'solid', borderColor: tint, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="band" color={tint} size={14} />
    </View>
  );
}
