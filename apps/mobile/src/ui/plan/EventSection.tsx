import { useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { formatLongDay } from '@/data/dailyDerived';
import { eventStatus } from '@/data/event';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { todayIso } from '@/lib/format';

import { AppText } from '../AppText';
import { Icon } from '../Icon';
import { CapHeader } from '../ListGroup';
import { Num } from '../Num';
import { radius, spacing, useTheme } from '../theme';
import { EventSheet } from './EventSheet';

export function EventSection(): ReactElement {
  const { userData } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const [editing, setEditing] = useState(false);
  const today = todayIso(new Date());
  const status = eventStatus(userData.event, today);

  const title = status.kind === 'none' ? t('plan.event.empty') : status.event.name;
  const detail = (): string => {
    if (status.kind === 'none') return t('plan.event.empty.body');
    const { date, goal } = status.event;
    return [formatLongDay(date, language), goal === null ? null : t('plan.event.row.goal', { goal }), status.kind === 'finished' ? t('plan.event.row.over') : null]
      .filter((part) => part !== null)
      .join(' · ');
  };
  const daysLeft = status.kind === 'upcoming' ? status.daysLeft : null;
  const countLabel = daysLeft === null ? null : daysLeft === 0 ? t('plan.event.row.today') : t(countKey(daysLeft, 'plan.event.row.dayToGo', 'plan.event.row.daysToGo'));
  const spoken = daysLeft === null || countLabel === null ? null : daysLeft === 0 ? countLabel : `${daysLeft} ${countLabel}`;
  const label =
    status.kind === 'none'
      ? `${title} ${detail()}`
      : t('plan.event.row.a11y', { details: [status.event.name, detail(), spoken].filter((part) => part !== null).join(', ') });

  return (
    <View style={{ gap: spacing.sm }}>
      <CapHeader title={t('plan.event.title')} />
      <View style={{ backgroundColor: colors.surface, borderRadius: radius.md, paddingVertical: 4, paddingHorizontal: spacing.lg }}>
        <Pressable
          testID="event-row"
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={() => setEditing(true)}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 68, paddingVertical: spacing.md, opacity: pressed ? 0.7 : 1 })}>
          <View style={{ width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="flag" size={20} color={colors.textSoft} />
          </View>
          <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
            <AppText variant="bodyStrong" testID="event-row-title">
              {title}
            </AppText>
            <AppText variant="label" muted testID="event-row-detail">
              {detail()}
            </AppText>
          </View>
          {daysLeft === null ? null : (
            <View style={{ alignItems: 'flex-end' }} testID="event-row-count">
              {daysLeft === 0 ? null : <Num size={32}>{String(daysLeft)}</Num>}
              <AppText variant="caption" muted>
                {countLabel}
              </AppText>
            </View>
          )}
          <Icon name={status.kind === 'none' ? 'plus' : 'chevronRight'} size={18} color={status.kind === 'none' ? colors.link : colors.textMuted} />
        </Pressable>
      </View>
      {status.kind === 'upcoming' ? (
        <AppText variant="label" muted testID="event-note">
          {t('plan.event.note')}
        </AppText>
      ) : null}
      {editing ? <EventSheet event={userData.event} today={today} onClose={() => setEditing(false)} /> : null}
    </View>
  );
}
