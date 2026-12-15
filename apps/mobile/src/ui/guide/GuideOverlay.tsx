import { useEffect, useState, type ReactElement } from 'react';
import { AccessibilityInfo, BackHandler, Pressable, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { radius, spacing, useTheme } from '@/ui/theme';

import { useGuide } from './GuideProvider';
import { guideStepView } from './machine';
import { cardTop, scrollNeeded, type TargetId, type TargetRect, type Viewport } from './targets';
import { tourStopView } from './tours';

const RING = 6;
const CARD_ROOM = 300;
const SETTLE_MS = 150;
const CARD_GAP = RING + spacing.lg;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The part of the window between the status bar and the gesture or button bar. */
function useSafeRoom(): Viewport {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return { top: insets.top + spacing.md, bottom: height - insets.bottom - spacing.md };
}

/** Where the control is, after the page has scrolled it into the part of the window the card leaves free. */
function useTargetRect(target: TargetId | null, card: number): TargetRect | null {
  const api = useGuide();
  const room = useSafeRoom();
  const insets = useSafeAreaInsets();
  const [rect, setRect] = useState<TargetRect | null>(null);
  const [version, setVersion] = useState(0);
  const registry = api?.registry ?? null;
  const scroller = api?.scroller ?? null;
  useEffect(() => (registry === null ? undefined : registry.subscribe(() => setVersion((v) => v + 1))), [registry]);
  useEffect(() => {
    if (registry === null || target === null) {
      setRect(null);
      return undefined;
    }
    let live = true;
    const run = async (): Promise<void> => {
      await wait(SETTLE_MS);
      let found = await registry.measure(target);
      const page = scroller?.() ?? null;
      if (found !== null && page !== null) {
        const needed = scrollNeeded(found, { top: insets.top + spacing.xl, bottom: room.bottom - (card > 0 ? card + CARD_GAP : CARD_ROOM) });
        if (needed !== 0) {
          page.scrollBy(needed);
          await wait(SETTLE_MS);
          found = await registry.measure(target);
        }
      }
      if (live) setRect(found);
    };
    void run();
    return () => {
      live = false;
    };
  }, [registry, scroller, target, version, room.bottom, card, insets.top]);
  return target === null ? null : rect;
}

/**
 * Dims everything but the control. A tour holds the screen still, so its shades take touches; a live guide only
 * shows the way, so its shades let every touch through and it dims nothing when the control is not there.
 */
function Dim({ rect, blocking }: { rect: TargetRect | null; blocking: boolean }): ReactElement | null {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const pointerEvents = blocking ? 'auto' : 'none';
  const shade = { position: 'absolute' as const, backgroundColor: colors.background, opacity: 0.85 };
  if (rect === null) return blocking ? <View pointerEvents="auto" style={{ ...shade, top: 0, left: 0, right: 0, bottom: 0 }} testID="guide-dim" /> : null;
  const top = Math.max(0, rect.y - RING);
  const bottom = Math.min(height, rect.y + rect.height + RING);
  const left = Math.max(0, rect.x - RING);
  const right = Math.min(width, rect.x + rect.width + RING);
  return (
    <>
      <View pointerEvents={pointerEvents} testID="guide-dim" style={{ ...shade, top: 0, left: 0, right: 0, height: top }} />
      <View pointerEvents={pointerEvents} style={{ ...shade, top: bottom, left: 0, right: 0, bottom: 0 }} />
      <View pointerEvents={pointerEvents} style={{ ...shade, top, left: 0, width: left, height: bottom - top }} />
      <View pointerEvents={pointerEvents} style={{ ...shade, top, left: right, right: 0, height: bottom - top }} />
      {blocking ? <View pointerEvents="auto" style={{ position: 'absolute', top, left, width: right - left, height: bottom - top }} /> : null}
      <View pointerEvents="none" testID="guide-ring" style={{ position: 'absolute', top, left, width: right - left, height: bottom - top, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.text }} />
    </>
  );
}

/** "Show me around" and the live guides: the app points at a real control and says what it is or what to do with it. */
export function GuideOverlay(): ReactElement | null {
  const api = useGuide();
  const { t } = useT();
  const { colors } = useTheme();
  const room = useSafeRoom();
  const [card, setCard] = useState(0);
  const [missingOpen, setMissingOpen] = useState(false);
  const stop = api === null ? null : tourStopView(api.tour, t);
  const step = api === null || api.guide.kind !== 'running' || api.context === null ? null : guideStepView(api.guide.run, api.context, t);
  const target = stop?.target ?? step?.target ?? null;
  const rect = useTargetRect(target, card);
  const announcement = stop?.announcement ?? step?.announcement ?? null;
  useEffect(() => {
    setMissingOpen(false);
    if (announcement !== null) AccessibilityInfo.announceForAccessibility(announcement);
  }, [announcement]);
  const touring = stop !== null;
  const stopRun = api?.stop;
  useEffect(() => {
    if (!touring || stopRun === undefined) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      stopRun();
      return true;
    });
    return () => subscription.remove();
  }, [touring, stopRun]);
  if (api === null || (stop === null && step === null)) return null;
  const ink = colors.primaryOn;
  const onCardLayout = (event: LayoutChangeEvent): void => {
    const next = Math.round(event.nativeEvent.layout.height);
    setCard((current) => (current === next ? current : next));
  };

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} testID="guide-overlay">
      <Dim rect={rect} blocking={stop !== null} />
      <View
        accessibilityViewIsModal={stop !== null}
        accessibilityRole="none"
        accessibilityLabel={announcement ?? undefined}
        testID={stop !== null ? 'tour-card' : 'guide-card'}
        onLayout={onCardLayout}
        style={{ position: 'absolute', left: spacing.md, right: spacing.md, top: cardTop(rect, card, room, CARD_GAP), opacity: card > 0 ? 1 : 0, borderRadius: radius.lg, backgroundColor: colors.primary, padding: 20, gap: 10 }}>
        {stop !== null ? (
          <>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm }}>
              <AppText variant="title" color={ink} style={{ flexShrink: 1 }} testID="tour-title">
                {stop.title}
              </AppText>
              <AppText variant="label" color={ink} style={{ fontWeight: '600' }} testID="tour-count">
                {stop.count}
              </AppText>
            </View>
            <AppText variant="lead" color={ink} testID="tour-text">
              {stop.text}
            </AppText>
            {stop.hint === null ? null : (
              <AppText variant="lead" color={ink} testID="tour-hint">
                {stop.hint}
              </AppText>
            )}
            <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {Array.from({ length: stop.stops }, (_, i) => (
                <View key={i} style={{ width: i === stop.index ? 22 : 8, height: 8, borderRadius: radius.pill, backgroundColor: ink, opacity: i === stop.index ? 1 : 0.35 }} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: !stop.canGoBack }}
                disabled={!stop.canGoBack}
                onPress={api.back}
                testID="tour-back"
                style={{ flexGrow: 1, flexBasis: 80, minHeight: 48, borderRadius: radius.pill, borderWidth: 2, borderColor: ink, alignItems: 'center', justifyContent: 'center', opacity: stop.canGoBack ? 1 : 0.4 }}>
                <AppText variant="action" color={ink}>
                  {stop.back}
                </AppText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={api.next}
                testID="tour-next"
                style={{ flexGrow: 2, flexBasis: 120, minHeight: 48, borderRadius: radius.pill, backgroundColor: ink, alignItems: 'center', justifyContent: 'center' }}>
                <AppText variant="action" color={colors.primary}>
                  {stop.next}
                </AppText>
              </Pressable>
            </View>
            <Pressable accessibilityRole="button" onPress={api.stop} testID="tour-stop" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
              <AppText variant="link" color={ink}>
                {stop.stop}
              </AppText>
            </Pressable>
          </>
        ) : step !== null ? (
          <>
            <AppText variant="label" color={ink} style={{ fontWeight: '600' }} testID="guide-count">
              {step.count}
            </AppText>
            <AppText variant="lead" color={ink} testID="guide-text">
              {step.text}
            </AppText>
            {missingOpen ? (
              <AppText variant="body" color={ink} testID="guide-missing">
                {step.missing}
              </AppText>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {missingOpen || step.missing === '' ? null : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setMissingOpen(true)}
                  testID="guide-why"
                  style={{ flexGrow: 2, flexBasis: 120, minHeight: 48, borderRadius: radius.pill, borderWidth: 2, borderColor: ink, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md }}>
                  <AppText variant="action" color={ink}>
                    {t('guide.notThere')}
                  </AppText>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={api.stop}
                testID="guide-stop"
                style={{ flexGrow: 1, flexBasis: 80, minHeight: 48, borderRadius: radius.pill, backgroundColor: ink, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md }}>
                <AppText variant="action" color={colors.primary}>
                  {t('guide.stop')}
                </AppText>
              </Pressable>
            </View>
          </>
        ) : null}
      </View>
    </View>
  );
}
