import { useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { daysBetween } from '@/data/cycle';
import { useAppData } from '@/data/context';
import { formatLongDay } from '@/data/dailyDerived';
import { addDays } from '@/data/derived';
import { EVENT_GOAL_MAX, EVENT_NAME_MAX, parseEvent, type TrainingEvent } from '@/data/event';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';

import { AppText } from '../AppText';
import { Card, CardHeader } from '../Card';
import { Button, Field } from '../controls';
import { Icon } from '../Icon';
import { Sheet } from '../Sheet';
import { spacing, useTheme } from '../theme';
import { EventDatePicker } from './EventDatePicker';

interface Props {
  event: TrainingEvent | null;
  today: string;
  onClose: () => void;
}

export function EventSheet({ event, today, onClose }: Props): ReactElement {
  const { updateUserData } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const [name, setName] = useState(event?.name ?? '');
  const [date, setDate] = useState<string | null>(event?.date ?? null);
  const [goal, setGoal] = useState(event?.goal ?? '');
  const [picking, setPicking] = useState(false);
  const tomorrow = addDays(today, 1);
  const draft = parseEvent({ name, date: date ?? '', goal });
  const savable = draft !== null && (draft.date >= tomorrow || draft.date === event?.date);

  const dateText = date === null ? null : `${formatLongDay(date, language)} ${date.slice(0, 4)}`;
  const dateHint = (): string => {
    if (date === null) return t('plan.event.date.hint');
    const left = daysBetween(today, date);
    if (left < 0) return t('plan.event.date.past');
    if (left === 0) return t('plan.event.date.today');
    return t(countKey(left, 'plan.event.date.inOne', 'plan.event.date.in'), { count: left });
  };

  const store = async (next: TrainingEvent | null): Promise<void> => {
    if (await updateUserData({ event: next })) onClose();
  };

  return (
    <Sheet visible onClose={onClose} title={t(event === null ? 'plan.event.add' : 'plan.event.title')} subtitle={t('plan.event.subtitle')} testID="event-sheet">
      <Field label={t('plan.event.name')} value={name} onChangeText={setName} maxLength={EVENT_NAME_MAX} placeholder={t('plan.event.name.example')} hint={t('plan.event.name.hint')} testID="event-name" />
      <View style={{ gap: 6 }}>
        <AppText variant="label" muted>
          {t('plan.event.date')}
        </AppText>
        <Pressable
          testID="event-date"
          accessibilityRole="button"
          accessibilityLabel={`${t('plan.event.date')}, ${dateText ?? t('plan.event.date.pick')}`}
          accessibilityState={{ expanded: picking }}
          onPress={() => setPicking((open) => !open)}
          style={{ minHeight: 52, borderRadius: 12, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surfaceAlt, paddingHorizontal: 14, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <AppText variant="lead" color={dateText === null ? colors.textFaint : colors.text} style={{ flex: 1, minWidth: 0 }}>
            {dateText ?? t('plan.event.date.pick')}
          </AppText>
          <Icon name="calendar" size={18} color={colors.textMuted} />
        </Pressable>
        <AppText variant="caption" muted testID="event-date-hint">
          {dateHint()}
        </AppText>
      </View>
      {picking ? (
        <EventDatePicker
          selected={date}
          from={tomorrow}
          onPick={(day) => {
            setDate(day);
            setPicking(false);
          }}
        />
      ) : null}
      <Field label={t('plan.event.goal')} value={goal} onChangeText={setGoal} maxLength={EVENT_GOAL_MAX} placeholder={t('plan.event.goal.example')} hint={t('plan.event.goal.hint')} testID="event-goal" />
      <Card testID="event-changes">
        <CardHeader title={t('plan.event.changes')} />
        <AppText variant="body" color={colors.textSoft}>
          {t('plan.event.changes.does')}
        </AppText>
        <AppText variant="body" muted>
          {t('plan.event.changes.not')}
        </AppText>
      </Card>
      <Button label={t('common.save')} onPress={() => void store(draft)} disabled={!savable} testID="event-save" />
      {event === null ? (
        <Button label={t('common.cancel')} variant="tertiary" onPress={onClose} testID="event-cancel" />
      ) : (
        <View>
          <Button label={t('plan.event.remove')} variant="tertiary" icon="trash" onPress={() => void store(null)} testID="event-remove" />
          <AppText variant="caption" muted style={{ textAlign: 'center' }}>
            {t('plan.event.remove.note')}
          </AppText>
        </View>
      )}
    </Sheet>
  );
}
