import { router, type Href } from 'expo-router';
import { useMemo, type ReactElement } from 'react';
import { View } from 'react-native';

import { buildYearStory, storyYears } from '@/data/lookBack/buildYearStory';
import type { Story } from '@/data/lookBack/types';
import { useAppData } from '@/data/context';
import { useLookBack } from '@/data/lookBack/useLookBack';
import { useT } from '@/i18n/useT';
import { todayIso } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { useLayout } from '@/ui/layout';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { MonthDials, type DialPalette } from '@/ui/lookBack/MonthDials';
import { lookBackRow, measuredInYear, readyDate, yearStatus } from '@/ui/lookBack/rowState';
import { ToggleRow } from '@/ui/manage/rows';
import { Num } from '@/ui/Num';
import { Screen } from '@/ui/Screen';
import { spacing, useTheme } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

const DIALS_PER_ROW = 6;
const DIAL_MAX = 48;
const DIAL_MIN = 28;
const DIAL_GUTTER = 8;
const WATCH_HEIGHT = 52;

function storyHref(year: number): Href {
  return `/you/looking-back/story?year=${year}`;
}

export default function LookingBackScreen(): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { width, gutter } = useLayout();
  const { userData, updateUserData } = useAppData();
  const input = useLookBack();
  const on = userData.yearStory;
  const notify = userData.notifications.yearStoryReady !== false;
  const today = useMemo(() => todayIso(new Date()), []);
  const row = useMemo(() => (input === null || !on ? null : lookBackRow(input.days, today, true)), [input, on, today]);
  const story = useMemo(() => (input === null || row === null ? null : buildYearStory(input, row.year, today)), [input, row, today]);
  const earlier = useMemo(() => {
    if (input === null || row === null) return [];
    return storyYears(input, today)
      .filter((year) => year < row.year)
      .flatMap((year) => {
        const found = buildYearStory(input, year, today);
        return found === null ? [] : [found];
      });
  }, [input, row, today]);
  const palette = useMemo<DialPalette>(() => ({ ring: colors.accent, track: colors.ringTrack, run: colors.metric.streak, text: colors.text }), [colors]);
  const dialSize = Math.max(DIAL_MIN, Math.min(DIAL_MAX, Math.floor((width - 2 * gutter - 2 * spacing.lg - DIAL_GUTTER * (DIALS_PER_ROW - 1)) / DIALS_PER_ROW)));

  const days = input === null || row === null ? 0 : measuredInYear(input.days, row.year, today);
  const status = row === null ? null : yearStatus(t, language, row, days, today);

  return (
    <Screen tint="load" testID="looking-back-screen" header={<TopBar title={t('lookBack.row.title')} />}>
      {row === null || status === null ? null : (
        <Card testID="looking-back-year" style={{ gap: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md }}>
            <Num size={40} maxFontSizeMultiplier={1.3}>
              {row.year}
            </Num>
            {story === null ? null : (
              <AppText variant="label" muted style={{ flexShrink: 1 }}>
                {t('lookBack.page.slides', { count: story.slides.length })}
              </AppText>
            )}
          </View>
          {story === null ? null : <MonthDials dials={story.dials} palette={palette} variant="plain" size={dialSize} testID="looking-back-dials" />}
          <AppText variant="body">{status}</AppText>
          {row.kind === 'ready' ? (
            <Button label={t('lookBack.page.watch')} accessibilityLabel={t('lookBack.page.watchLabel', { year: row.year })} icon="play" onPress={() => router.push(storyHref(row.year))} testID="looking-back-watch" style={{ minHeight: WATCH_HEIGHT }} />
          ) : null}
        </Card>
      )}
      {earlier.length === 0 ? null : (
        <>
          <CapHeader title={t('lookBack.page.earlier')} />
          <ListGroup>
            {earlier.map((past) => (
              <ListRow key={past.year} title={String(past.year)} subtitle={earlierDetail(t, past)} href={storyHref(past.year)} testID={`looking-back-earlier-${past.year}`} />
            ))}
          </ListGroup>
        </>
      )}
      <CapHeader title={t('lookBack.page.settings')} />
      <ListGroup>
        <ToggleRow
          title={t('lookBack.settings.story')}
          subtitle={t('lookBack.settings.storySub', { date: readyDate(Number(today.slice(0, 4)), language) })}
          value={on}
          onChange={(value) => void updateUserData({ yearStory: value })}
          testID="looking-back-story-switch"
        />
        <ToggleRow
          title={t('lookBack.settings.notify')}
          subtitle={t('lookBack.settings.notifySub')}
          value={notify}
          onChange={(value) => void updateUserData({ notifications: { ...userData.notifications, yearStoryReady: value } })}
          disabled={!on}
          testID="looking-back-notify-switch"
        />
      </ListGroup>
      {userData.notifications.enabled ? null : (
        <AppText variant="caption" muted testID="looking-back-notify-off">
          {t('lookBack.settings.notifyOff')}
        </AppText>
      )}
      <Card tone="outline" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md }}>
        <Icon name="shield" size={20} color={colors.textMuted} />
        <AppText variant="body" muted style={{ flex: 1, minWidth: 0 }}>
          {t('lookBack.page.note')}
        </AppText>
      </Card>
    </Screen>
  );
}

function earlierDetail(t: ReturnType<typeof useT>['t'], story: Story): string {
  return story.source === 'imported' ? t('lookBack.page.earlier.imported', { slides: story.slides.length }) : t('lookBack.page.earlier.band', { slides: story.slides.length, days: story.measured });
}
