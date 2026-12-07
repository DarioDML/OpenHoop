import { useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { formatLongDay, formatMonthTitle, monthGrid, shiftMonth, weekdayInitials } from '@/data/dailyDerived';
import { useT } from '@/i18n/useT';

import { AppText } from '../AppText';
import { Icon } from '../Icon';
import { radius, useTheme } from '../theme';

const CELL_HEIGHT = 44;

interface Month {
  year: number;
  month: number;
}

function monthOf(day: string): Month {
  return { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) };
}

const monthIndex = ({ year, month }: Month): number => year * 12 + month;

interface Props {
  selected: string | null;
  from: string;
  onPick: (day: string) => void;
}

export function EventDatePicker({ selected, from, onPick }: Props): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const [shown, setShown] = useState(() => monthOf(selected !== null && selected > from ? selected : from));
  const canPrev = monthIndex(shown) > monthIndex(monthOf(from));

  const arrow = (direction: 'prev' | 'next', enabled: boolean) => (
    <Pressable
      testID={`event-month-${direction}`}
      accessibilityRole="button"
      accessibilityLabel={t(direction === 'prev' ? 'home.previousMonth' : 'home.nextMonth')}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={() => setShown(shiftMonth(shown.year, shown.month, direction === 'prev' ? -1 : 1))}
      style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={direction === 'prev' ? 'back' : 'chevronRight'} size={18} strokeWidth={2} color={enabled ? colors.text : colors.textFaint} />
    </Pressable>
  );

  return (
    <View style={{ gap: 4 }} testID="event-calendar">
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {arrow('prev', canPrev)}
        <AppText variant="bodyStrong" testID="event-month-title" style={{ flexShrink: 1, textAlign: 'center', textTransform: 'capitalize' }}>
          {formatMonthTitle(shown.year, shown.month, language)}
        </AppText>
        {arrow('next', true)}
      </View>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {weekdayInitials(language).map((letter, i) => (
          <AppText key={i} variant="caption" muted style={{ flex: 1, textAlign: 'center' }}>
            {letter}
          </AppText>
        ))}
      </View>
      {monthGrid(shown.year, shown.month).map((week, w) => (
        <View key={w} style={{ flexDirection: 'row', gap: 4 }}>
          {week.map(({ day }, c) => {
            if (day === null) return <View key={c} style={{ flex: 1, height: CELL_HEIGHT }} />;
            const enabled = day >= from;
            const isSelected = day === selected;
            return (
              <Pressable
                key={c}
                testID={`event-day-${day}`}
                accessibilityRole="button"
                accessibilityLabel={`${formatLongDay(day, language)} ${day.slice(0, 4)}`}
                accessibilityState={{ selected: isSelected, disabled: !enabled }}
                disabled={!enabled}
                onPress={() => onPick(day)}
                style={{ flex: 1, height: CELL_HEIGHT, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: isSelected ? colors.primary : 'transparent' }}>
                <AppText variant="label" numeric color={isSelected ? colors.primaryOn : enabled ? colors.text : colors.textFaint}>
                  {Number(day.slice(8))}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
