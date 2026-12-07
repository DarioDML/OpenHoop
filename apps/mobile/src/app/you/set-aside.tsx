import { PLAUSIBLE_HR_MAX_BPM, PLAUSIBLE_HR_MIN_BPM, PLAUSIBLE_SLEEP_MAX_S, PLAUSIBLE_SPAN_MAX_S } from '@openhoop/analytics';
import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { formatHm, formatLongDay } from '@/data/dailyDerived';
import { isSpanItem, spanSeconds, type SetAsideEntry } from '@/data/setAside';
import { useT } from '@/i18n/useT';
import { openTab } from '@/lib/openTab';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { ListGroup } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { Num } from '@/ui/Num';
import { useSetAsideEntries } from '@/ui/setAside/SetAsideRows';
import { entryIcon, SetAsideIcon } from '@/ui/setAside/SetAsideRow';
import { entryName, fullReason, rangeText } from '@/ui/setAside/text';
import { spacing, useTheme } from '@/ui/theme';

const HOUR_S = 3_600;

function ValueRow({ entry }: { entry: SetAsideEntry }): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { item, href } = entry;
  const span = isSpanItem(item);
  const value = isSpanItem(item) ? formatHm(spanSeconds(item)) : String(Math.round(item.value));
  const when = isSpanItem(item)
    ? rangeText(t, language, item.start, item.end, entry.tzOffsetS)
    : t('setAside.list.reading', { day: formatLongDay(item.day, language), field: t(`setAside.field.${item.field}`) });
  return (
    <View testID={`set-aside-${entry.key}`} style={{ flexDirection: 'row', gap: spacing.md, paddingVertical: spacing.md }}>
      <SetAsideIcon icon={entryIcon(entry)} />
      <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: spacing.sm }}>
          <AppText variant="bodyStrong" style={{ flexShrink: 1 }}>
            {entryName(t, entry)}
          </AppText>
          <Num size={28} unit={span ? undefined : t('unit.bpm')} unitSize={13} unitColor={colors.textMuted} testID={`set-aside-${entry.key}-value`}>
            {value}
          </Num>
        </View>
        <AppText variant="label" soft numeric>
          {when}
        </AppText>
        <AppText variant="label" muted testID={`set-aside-${entry.key}-why`}>
          {fullReason(t, item)}
        </AppText>
        {href === null ? (
          <AppText variant="label" muted style={{ fontWeight: '500' }} testID={`set-aside-${entry.key}-nofix`}>
            {t('setAside.noFix')}
          </AppText>
        ) : (
          <Pressable accessibilityRole="link" onPress={() => openTab(href)} testID={`set-aside-${entry.key}-fix`} style={{ minHeight: 44, justifyContent: 'center' }}>
            <AppText variant="link">{t(item.kind === 'sleep' ? 'setAside.fixTimes' : 'setAside.fixEnd')}</AppText>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export default function SetAsideScreen() {
  const { t } = useT();
  const entries = useSetAsideEntries();
  const checks = [
    t('setAside.checks.workout', { hours: PLAUSIBLE_SPAN_MAX_S / HOUR_S }),
    t('setAside.checks.sleep', { hours: PLAUSIBLE_SLEEP_MAX_S / HOUR_S }),
    t('setAside.checks.heartRate', { min: PLAUSIBLE_HR_MIN_BPM, max: PLAUSIBLE_HR_MAX_BPM }),
  ];
  return (
    <SettingsPage title={t('setAside.list.title')} testID="set-aside">
      <AppText variant="body" soft>
        {t('setAside.list.intro')}
      </AppText>
      <AppText variant="cardTitle" testID="set-aside-count">
        {entries.length === 0 ? t('setAside.list.none') : entries.length === 1 ? t('setAside.list.countOne') : t('setAside.list.count', { count: entries.length })}
      </AppText>
      {entries.length === 0 ? null : (
        <ListGroup>
          {entries.map((entry) => (
            <ValueRow key={entry.key} entry={entry} />
          ))}
        </ListGroup>
      )}
      <Card testID="set-aside-checks" style={{ gap: spacing.sm }}>
        <AppText variant="cardTitle">{t('setAside.checks.title')}</AppText>
        {checks.map((check) => (
          <AppText key={check} variant="body" soft>
            {check}
          </AppText>
        ))}
        <AppText variant="label" muted>
          {t('setAside.checks.fix')}
        </AppText>
      </Card>
    </SettingsPage>
  );
}
