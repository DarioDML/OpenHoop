import { router } from 'expo-router';
import { useCallback, useMemo, useRef, useState, type ReactElement } from 'react';
import { Animated, Platform, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { openTab } from '@/lib/openTab';
import { Button } from '@/ui/controls';
import { Icon, type IconName } from '@/ui/Icon';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { NoticeCard } from '@/ui/NoticeCard';
import { radius, useTheme } from '@/ui/theme';
import { LAST_PAGE, WELCOME_PAGES, sheetBottomPad, welcomeFit, type SheetNeed, type WelcomeFit } from '@/ui/welcome/fit';
import { useWelcomePager } from '@/ui/welcome/useWelcomePager';
import { WelcomeBackdrop } from '@/ui/welcome/WelcomeBackdrop';
import { DayHero, EndHero, MorningHero, NightHero, StartHero } from '@/ui/welcome/WelcomeHero';
import { WelcomeSheet } from '@/ui/welcome/WelcomeSheet';
import { WelcomeTopBar } from '@/ui/welcome/WelcomeTopBar';

type MeasuredNeed = { [K in keyof SheetNeed]: number | null };

const NOT_MEASURED: readonly MeasuredNeed[] = Array.from({ length: WELCOME_PAGES }, () => ({ text: null, actions: null }));
const TEXT_GUESS = 112;
const BUTTON_GUESS = 56;
const LAST_ACTIONS_GUESS = 213;
const TILE = 40;
const DOUBLE_TAP_MS = 600;

function RowTile({ icon }: { icon: IconName }): ReactElement {
  const { colors } = useTheme();
  return (
    <View style={{ width: TILE, height: TILE, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} color={colors.textSoft} size={20} />
    </View>
  );
}

function pageHero(page: number, fit: WelcomeFit): ReactElement {
  if (page === 0) return <StartHero fit={fit} />;
  if (page === 1) return <NightHero fit={fit} />;
  if (page === 2) return <MorningHero fit={fit} />;
  return page === 3 ? <DayHero fit={fit} /> : <EndHero fit={fit} />;
}

export default function WelcomeScreen() {
  const { t } = useT();
  const { colors } = useTheme();
  const { updateSettings, updateUserData } = useAppData();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [area, setArea] = useState({ width: window.width, height: window.height });
  const [needs, setNeeds] = useState(NOT_MEASURED);
  const { page, scrollX, scrollRef, onScroll, onScrollBeginDrag, onMomentumScrollEnd, goTo, headers } = useWelcomePager(area.width);

  const nextPressedAt = useRef(0);

  const bottomPad = sheetBottomPad(insets.bottom, Platform.OS === 'android');
  const ready = needs.every(({ text, actions }) => text !== null && actions !== null);
  const fit = useMemo(
    () =>
      welcomeFit(
        { width: area.width, height: area.height, top: insets.top, bottom: bottomPad, fontScale: window.fontScale },
        needs.map(({ text, actions }, i) => ({ text: text ?? TEXT_GUESS, actions: actions ?? (i === LAST_PAGE ? LAST_ACTIONS_GUESS : BUTTON_GUESS) })),
      ),
    [area, bottomPad, insets.top, needs, window.fontScale],
  );

  const onArea = useCallback((event: LayoutChangeEvent): void => {
    const { width, height } = event.nativeEvent.layout;
    if (width <= 0) return;
    setArea((current) => (current.width === width && current.height === height ? current : { width, height }));
  }, []);

  const onMeasure = useCallback((index: number, part: keyof SheetNeed, height: number): void => {
    setNeeds((current) => (current[index]?.[part] === height ? current : current.map((need, i) => (i === index ? { ...need, [part]: height } : need))));
  }, []);

  const next = useCallback(
    (from: number): void => {
      nextPressedAt.current = Date.now();
      goTo(from + 1);
    },
    [goTo],
  );

  const startDemo = useCallback(async (): Promise<void> => {
    // The demo row lies where the button of the page before was, so the second tap of a double tap must not start it.
    if (Date.now() - nextPressedAt.current < DOUBLE_TAP_MS) return;
    try {
      await updateSettings({ dataSource: 'demo' });
      if (!(await updateUserData({ onboardingDone: true }))) return;
    } catch {
      return;
    }
    openTab('/');
  }, [updateSettings, updateUserData]);

  const pages = useMemo(() => {
    const copy = [
      { title: t('onboarding.welcome.title'), body: t('onboarding.welcome.body') },
      { title: t('onboarding.welcome.nightTitle'), body: t('onboarding.welcome.nightBody') },
      { title: t('onboarding.welcome.morningTitle'), body: t('onboarding.welcome.morningBody') },
      { title: t('onboarding.welcome.dayTitle'), body: t('onboarding.welcome.dayBody') },
      { title: t('onboarding.welcome.turnTitle'), body: t('onboarding.welcome.turnBody') },
    ];
    return copy.map(({ title, body }, i) => (
      <View key={i} style={{ flex: 1 }}>
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, opacity: ready ? 1 : 0 }}>
          {ready ? <WelcomeBackdrop page={i} fit={fit} /> : null}
          {pageHero(i, fit)}
        </View>
        <WelcomeSheet
          page={i}
          top={fit.sheetTops[i] ?? 0}
          bottomPad={bottomPad}
          scrolls={fit.scrolls[i] ?? false}
          title={title}
          body={body}
          notice={i === LAST_PAGE ? <NoticeCard /> : undefined}
          headerRef={headers[i] ?? null}
          onMeasure={onMeasure}>
          {i === LAST_PAGE ? (
            <>
              <Button label={t('onboarding.welcome.start')} onPress={() => router.push('/onboarding/profile')} testID="welcome-start" />
              <ListGroup>
                <ListRow
                  title={t('onboarding.welcome.haveData')}
                  subtitle={t('onboarding.welcome.haveDataBody')}
                  leading={<RowTile icon="import" />}
                  onPress={() => router.push('/you/data')}
                  testID="welcome-have-data"
                />
                <ListRow title={t('onboarding.welcome.demo')} subtitle={t('onboarding.welcome.demoBody')} leading={<RowTile icon="band" />} onPress={() => void startDemo()} testID="welcome-demo" />
              </ListGroup>
            </>
          ) : (
            <Button label={i === 0 ? t('onboarding.welcome.begin') : t('common.continue')} onPress={() => next(i)} testID="welcome-next" />
          )}
        </WelcomeSheet>
      </View>
    ));
  }, [bottomPad, fit, headers, next, onMeasure, ready, startDemo, t]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} onLayout={onArea} testID="onboarding-welcome">
      <WelcomeTopBar page={page} width={area.width} scrollX={scrollX} top={fit.barTop} onBack={() => goTo(page - 1)} onSkip={() => goTo(LAST_PAGE)} />
      <Animated.ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onScroll}
        onScrollBeginDrag={onScrollBeginDrag}
        onMomentumScrollEnd={onMomentumScrollEnd}
        testID="welcome-pager">
        {pages.map((content, i) => (
          <View
            key={i}
            accessibilityElementsHidden={i !== page}
            importantForAccessibility={i === page ? 'auto' : 'no-hide-descendants'}
            style={{ width: area.width, height: area.height, overflow: 'hidden' }}
            testID={`welcome-page-${i + 1}`}>
            {content}
          </View>
        ))}
      </Animated.ScrollView>
    </View>
  );
}
