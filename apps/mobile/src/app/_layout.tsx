import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type Theme } from 'expo-router';
import type { ComponentProps } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Platform, View } from 'react-native';

import { CoachProvider } from '@/coach/CoachProvider';
import { LiveProvider } from '@/data/LiveProvider';
import { useNotificationOpen } from '@/data/useNotificationOpen';
import { useStealthSync } from '@/data/useStealthSync';
import { ViewRangeProvider } from '@/data/ViewRangeProvider';
import { PageTracker, SHEET_ROUTES } from '@/lib/openTab';
import { StravaProvider } from '@/strava/StravaProvider';
import { useAddOnWatch } from '@/ui/addOns/useAddOns';
import { ExplainProvider } from '@/ui/explain/ExplainProvider';
import { useAppFonts } from '@/ui/fonts';
import { GuideOverlay } from '@/ui/guide/GuideOverlay';
import { GuideProvider } from '@/ui/guide/GuideProvider';
import { darkColors, useTheme } from '@/ui/theme';
import { UndoAnnouncer } from '@/ui/UndoBar';

type ScreenOptions = NonNullable<ComponentProps<typeof Stack.Screen>['options']>;

const SHEET_OPTIONS: ScreenOptions = {
  presentation: 'transparentModal',
  animation: 'slide_from_bottom',
  contentStyle: { backgroundColor: 'transparent' },
};

/** An iOS modal would hide any page pushed after it, so there these are ordinary pages. */
const ACTIVITY_PRESENTATION: ScreenOptions = Platform.OS === 'ios' ? {} : { presentation: 'modal' };
/** A swipe from the edge would end a recording or leave a transfer halfway. */
const NO_SWIPE: ScreenOptions = { gestureEnabled: false };

const PAGE_OPTIONS: Readonly<Record<string, ScreenOptions>> = {
  'activity/add': ACTIVITY_PRESENTATION,
  'activity/edit': ACTIVITY_PRESENTATION,
  'activity/merge': ACTIVITY_PRESENTATION,
  'activity/start': ACTIVITY_PRESENTATION,
  'activity/gps': { ...ACTIVITY_PRESENTATION, ...NO_SWIPE },
  'activity/live': { ...ACTIVITY_PRESENTATION, ...NO_SWIPE },
  'onboarding/index': NO_SWIPE,
  'onboarding/connected': NO_SWIPE,
  'onboarding/setup': NO_SWIPE,
  'strength/live': NO_SWIPE,
  'you/looking-back/story': { gestureEnabled: false, animation: 'fade', statusBarStyle: 'light', contentStyle: { backgroundColor: darkColors.background } },
};

function RootStack() {
  const { colors, dark } = useTheme();
  useNotificationOpen();
  useStealthSync();
  useAddOnWatch();
  const base = dark ? DarkTheme : DefaultTheme;
  const navTheme: Theme = {
    ...base,
    colors: {
      ...base.colors,
      background: colors.background,
      card: colors.background,
      text: colors.text,
      border: colors.border,
      primary: colors.accent,
    },
  };

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <PageTracker />
      <UndoAnnouncer />
      <Stack screenOptions={{ headerShown: false, presentation: 'card', contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Screen name="(tabs)" />
        {SHEET_ROUTES.map((name) => (
          <Stack.Screen key={name} name={name} options={SHEET_OPTIONS} />
        ))}
        {Object.entries(PAGE_OPTIONS).map(([name, options]) => (
          <Stack.Screen key={name} name={name} options={options} />
        ))}
      </Stack>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  const fontsReady = useAppFonts();
  const { colors } = useTheme();
  return (
    <LiveProvider>
      <ViewRangeProvider>
        {fontsReady ? (
          <CoachProvider>
            <StravaProvider>
              <ExplainProvider>
                <GuideProvider overlay={<GuideOverlay />}>
                  <RootStack />
                </GuideProvider>
              </ExplainProvider>
            </StravaProvider>
          </CoachProvider>
        ) : (
          <View style={{ flex: 1, backgroundColor: colors.background }} />
        )}
      </ViewRangeProvider>
    </LiveProvider>
  );
}
