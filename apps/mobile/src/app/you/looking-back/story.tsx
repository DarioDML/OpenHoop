import { router, useLocalSearchParams, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { ActivityIndicator, PanResponder, Pressable, StyleSheet, View, useWindowDimensions, type GestureResponderEvent, type PanResponderGestureState } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppData } from '@/data/context';
import { buildYearStory } from '@/data/lookBack/buildYearStory';
import type { Story } from '@/data/lookBack/types';
import { useLookBack } from '@/data/lookBack/useLookBack';
import { useT } from '@/i18n/useT';
import { todayIso } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Icon } from '@/ui/Icon';
import { useLayout } from '@/ui/layout';
import { rowSubtitle, storyReady, yearOf } from '@/ui/lookBack/rowState';
import { StorySlide } from '@/ui/lookBack/StorySlide';
import { useStoryMotion } from '@/ui/lookBack/useStoryMotion';
import { darkColors } from '@/ui/theme';
import { goBack } from '@/ui/TopBar';

const HOLD_MS = 250;
const SWIPE_DOWN = 80;
const SWIPE_START = 12;
const BACK_ZONE = 1 / 3;
const CLOSE_SIZE = 48;

function isDownward(gesture: PanResponderGestureState, distance: number): boolean {
  return gesture.dy > distance && gesture.dy > Math.abs(gesture.dx);
}

function imageHref(year: number): Href {
  return `/you/looking-back/image?year=${year}`;
}

function Frame({ children, handlers }: { children: ReactNode; handlers?: object }): ReactElement {
  return (
    <View style={styles.root} testID="story-root" {...handlers}>
      <StatusBar style="light" />
      {children}
    </View>
  );
}

function CloseButton(): ReactElement {
  const { t } = useT();
  const insets = useSafeAreaInsets();
  const { gutter } = useLayout();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={goBack} hitSlop={8} style={[styles.close, { top: insets.top + 4, right: gutter - 10 }]} testID="story-close">
      <Icon name="close" size={24} color={darkColors.text} />
    </Pressable>
  );
}

function Waiting({ message, title }: { message: string | null; title: string | null }): ReactElement {
  const { t } = useT();
  const { gutter } = useLayout();
  return (
    <Frame>
      <CloseButton />
      <View style={[styles.waiting, { paddingHorizontal: gutter }]}>
        {title === null || message === null ? (
          <ActivityIndicator color={darkColors.text} accessibilityLabel={t('lookBack.story.loading')} />
        ) : (
          <>
            <AppText variant="h1" color={darkColors.text} accessibilityRole="header">
              {title}
            </AppText>
            <AppText variant="lead" color={darkColors.textSoft}>
              {message}
            </AppText>
          </>
        )}
      </View>
    </Frame>
  );
}

function Pager({ story, today }: { story: Story; today: string }): ReactElement {
  const { width } = useWindowDimensions();
  const count = story.slides.length;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const motion = useStoryMotion(index, paused);
  const next = useCallback(() => setIndex((at) => Math.min(at + 1, count - 1)), [count]);
  const previous = useCallback(() => setIndex((at) => Math.max(at - 1, 0)), []);
  const restart = useCallback(() => setIndex(0), []);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_event, gesture) => isDownward(gesture, SWIPE_START),
        onPanResponderRelease: (_event, gesture) => {
          if (isDownward(gesture, SWIPE_DOWN)) goBack();
        },
      }),
    [],
  );
  const onTap = (event: GestureResponderEvent): void => {
    if (event.nativeEvent.pageX < width * BACK_ZONE) previous();
    else next();
  };
  const slide = story.slides[index];
  return (
    <Frame handlers={pan.panHandlers}>
      <Pressable accessible={false} style={styles.fill} onPress={onTap} onLongPress={() => setPaused(true)} onPressOut={() => setPaused(false)} delayLongPress={HOLD_MS} testID="story-tap">
        {slide === undefined ? null : <StorySlide slide={slide} story={story} today={today} index={index} count={count} onClose={goBack} onRestart={restart} onImage={() => router.push(imageHref(story.year))} onNext={next} onPrevious={previous} motion={motion} />}
      </Pressable>
    </Frame>
  );
}

export default function StoryScreen(): ReactElement {
  const params = useLocalSearchParams<{ year?: string }>();
  const { t, language } = useT();
  const input = useLookBack();
  const { userData } = useAppData();
  const today = useMemo(() => todayIso(new Date()), []);
  const year = yearOf(params.year, today);
  const ready = storyReady(year, today);
  const story = useMemo(() => (input === null || !ready ? null : buildYearStory(input, year, today)), [input, ready, year, today]);
  if (!userData.yearStory) return <Waiting title={t('lookBack.row.title')} message={rowSubtitle(t, language, { kind: 'off', year })} />;
  if (!ready) return <Waiting title={t('lookBack.notReady.title')} message={rowSubtitle(t, language, { kind: 'later', year })} />;
  if (input === null) return <Waiting title={null} message={null} />;
  if (story === null) return <Waiting title={t('lookBack.notReady.title')} message={rowSubtitle(t, language, { kind: 'tooFew', year })} />;
  return <Pager story={story} today={today} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: darkColors.background },
  fill: { flex: 1 },
  close: { position: 'absolute', zIndex: 2, width: CLOSE_SIZE, height: CLOSE_SIZE, alignItems: 'center', justifyContent: 'center' },
  waiting: { flex: 1, justifyContent: 'center', gap: 12 },
});
