import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type Theme } from 'expo-router';
import type { ComponentProps } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Platform, View } from 'react-native';

import { CoachProvider } from '@/coach/CoachProvider';
import { LiveProvider } from '@/data/LiveProvider';
import { useNotificationOpen } from '@/data/useNotificationOpen';
import { ViewRangeProvider } from '@/data/ViewRangeProvider';
import { PageTracker } from '@/lib/openTab';
import { StravaProvider } from '@/strava/StravaProvider';
import { ExplainProvider } from '@/ui/explain/ExplainProvider';
import { useAppFonts } from '@/ui/fonts';
import { useTheme } from '@/ui/theme';

type ScreenOptions = NonNullable<ComponentProps<typeof Stack.Screen>['options']>;

const SHEET_ROUTES = ['action-center', 'home/date-picker', 'settings/safety-lock'] as const;

const SHEET_OPTIONS: ScreenOptions = {
  presentation: 'transparentModal',
  animation: 'slide_from_bottom',
  contentStyle: { backgroundColor: 'transparent' },
};

/** iOS would show these as a card under the status bar, with the insets of a full screen. */
const ACTIVITY_OPTIONS: ScreenOptions = { presentation: Platform.OS === 'ios' ? 'fullScreenModal' : 'modal' };
const ACTIVITY_ROUTES = ['activity/add', 'activity/edit', 'activity/gps', 'activity/live', 'activity/start'] as const;

const NO_SWIPE: ScreenOptions = { gestureEnabled: false };
const NO_SWIPE_ROUTES = ['onboarding/index', 'onboarding/connected', 'onboarding/setup', 'strength/live'] as const;

function RootStack() {
  const { colors, dark } = useTheme();
  useNotificationOpen();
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
      <Stack screenOptions={{ headerShown: false, presentation: 'card', contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Screen name="(tabs)" />
        {SHEET_ROUTES.map((name) => (
          <Stack.Screen key={name} name={name} options={SHEET_OPTIONS} />
        ))}
        {ACTIVITY_ROUTES.map((name) => (
          <Stack.Screen key={name} name={name} options={ACTIVITY_OPTIONS} />
        ))}
        {NO_SWIPE_ROUTES.map((name) => (
          <Stack.Screen key={name} name={name} options={NO_SWIPE} />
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
                <RootStack />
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
