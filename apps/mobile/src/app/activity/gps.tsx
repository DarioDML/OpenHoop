import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatElapsed, parseActivityType } from '@/data/activityDerived';
import { caloriesForActivity } from '@/data/energyDerived';
import { aimAt } from '@/data/loadDerived';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { useAppData } from '@/data/context';
import { useWeightKg } from '@/data/useWeight';
import {
  gpsSignal,
  HIDDEN_ZONE_M,
  latestSplits,
  markerStepM,
  MIN_PACE_DISTANCE_M,
  paceComparison,
  paceSecondsPerKm,
  ROLLING_SPEED_WINDOW_MS,
  rollingPaceSecondsPerKm,
  rollingSpeedMps,
  routeSplits,
  speedComparison,
  speedKmh,
  usesPace,
  visibleRoute,
  type GpsSignal,
} from '@/data/route';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { formatLoad } from '@/lib/loadDisplay';
import { currentNetworkPrefs } from '@/net';
import { featureEnabled, strictestPrefs } from '@/net/features';
import { distanceIn, distanceUnit, formatDistance, formatPace, formatShortDistance, formatSpeed, unitLengthM, useUnits, type Measure } from '@/lib/units';
import { BuzzChip, LiveStatus, ZoneStrip } from '@/ui/activity/LiveParts';
import { RouteMap } from '@/ui/activity/RouteMap';
import { nowSeconds, useLiveRecording } from '@/ui/activity/useLiveRecording';
import { useRouteRecorder, type GpsState } from '@/ui/activity/useRouteRecorder';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip, type ChipTone } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { useLayout } from '@/ui/layout';
import { ListGroup } from '@/ui/ListGroup';
import { NoteBox } from '@/ui/manage/NoteBox';
import { Num } from '@/ui/Num';
import { radius, spacing, useTheme } from '@/ui/theme';
import { goBack } from '@/ui/TopBar';

const BLOCKED: Partial<Record<GpsState, TranslationKey>> = {
  denied: 'route.live.denied',
  approximate: 'route.live.approximate',
  unavailable: 'route.live.unavailable',
};

const SIGNAL: Record<GpsSignal, { key: TranslationKey; tone: ChipTone }> = {
  0: { key: 'route.live.signal.none', tone: 'negative' },
  1: { key: 'route.live.signal.weak', tone: 'warning' },
  2: { key: 'route.live.signal.fair', tone: 'warning' },
  3: { key: 'route.live.signal.good', tone: 'positive' },
};

const ZONE_KEYS = ['zone.1', 'zone.2', 'zone.3', 'zone.4', 'zone.5'] as const;
const SPLITS_SHOWN = 3;
const MAP_HEIGHT_DP = 200;

export default function GpsActivityScreen() {
  const { notice, userData, days, cycle, profile } = useAppData();
  const weightKg = useWeightKg();
  const targetsHidden = loadTargetsHidden(userData.pregnancyPrefs, cycle);
  const { t, language } = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { gutter } = useLayout();
  const { height: windowHeight } = useWindowDimensions();
  const units = useUnits();
  const params = useLocalSearchParams<{ type?: string; start?: string; live?: string }>();
  const type = parseActivityType(params.type);
  const recording = useLiveRecording(type, { adoptLive: params.live === '1', gps: true });
  const gps = useRouteRecorder(type);
  const [starting, setStarting] = useState(false);
  const [holdHint, setHoldHint] = useState(false);
  const { session, save, running, hud, heartRate, now } = recording;
  const fmt = (v: number, d = 0): string => formatNumber(v, d, language);

  const { smoothedPoints: points, progress } = gps;
  const { shown, lastSplits } = useMemo(
    () => ({
      shown: visibleRoute([...points], userData.hideRouteEnds ? HIDDEN_ZONE_M : 0, 0, markerStepM(progress.distanceM, units)),
      lastSplits: latestSplits(routeSplits(points, units), SPLITS_SHOWN),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- points is a mutable ref that keeps its identity; progress.version changes on every new fix
    [points, progress.version, progress.distanceM, userData.hideRouteEnds, units],
  );

  const begin = async (): Promise<void> => {
    if (starting) return;
    setStarting(true);
    try {
      if (await gps.start({ title: t('route.live.notice.title'), body: t('route.live.notice.body') })) await recording.begin();
    } finally {
      setStarting(false);
    }
  };

  const beginRef = useRef(begin);
  beginRef.current = begin;
  const autoStarted = useRef(false);
  useEffect(() => {
    if (params.start !== '1' || autoStarted.current) return;
    autoStarted.current = true;
    void beginRef.current();
  }, [params.start]);

  const pause = (): void => {
    gps.pause();
    recording.send({ kind: 'pause', at: nowSeconds() });
  };

  const resume = (): void => {
    gps.resume();
    recording.send({ kind: 'resume', at: nowSeconds() });
  };

  const finish = async (): Promise<void> => {
    const route = gps.stop();
    await recording.finish(route.length >= 2 ? route : undefined);
  };

  const blocked = session.phase === 'ready' ? BLOCKED[gps.state] : undefined;
  const pace = usesPace(type);
  const paceSeconds = paceSecondsPerKm(progress.distanceM, hud.activeS);
  const speed = speedKmh(progress.distanceM, hud.activeS);
  const paceValue: Measure | null = pace ? (paceSeconds === null ? null : formatPace(paceSeconds, units)) : speed === null ? null : formatSpeed(speed, units, language);
  const currentPaceSeconds = running ? rollingPaceSecondsPerKm(points, now * 1000) : null;
  const currentSpeedMps = running ? rollingSpeedMps(points, now * 1000) : null;
  const currentValue: Measure | null = pace
    ? currentPaceSeconds === null
      ? null
      : formatPace(currentPaceSeconds, units)
    : currentSpeedMps === null
      ? null
      : formatSpeed(currentSpeedMps * 3.6, units, language);
  const needs = formatShortDistance(MIN_PACE_DISTANCE_M, units, language);
  const distance = formatDistance(progress.distanceM, units, language, 2);
  const signal = gpsSignal(gps.state === 'recording', progress.accuracyM);
  const zone = hud.zone;
  const zoneColor = zone !== null && zone > 0 ? colors.zones[zone - 1] : undefined;
  const unitWord = distanceUnit(units);
  const markerText = (m: number): string => fmt(distanceIn(m, units), m % unitLengthM(units) === 0 ? 0 : 1);
  const mapHeight = Math.max(240, Math.round(windowHeight * 0.42));
  const network = strictestPrefs(userData.network, currentNetworkPrefs());
  const mapsOn = featureEnabled(network, 'maps');

  const footer =
    session.phase === 'ready' ? (
      blocked !== undefined ? (
        <Button label={t('route.live.withoutRoute')} variant="secondary" onPress={() => router.replace({ pathname: '/activity/live', params: { type, start: '1' } })} testID="gps-without-route" />
      ) : (
        <Button label={starting ? t('route.live.asking') : t('route.live.start')} icon="play" disabled={starting} onPress={() => void begin()} testID="gps-begin" />
      )
    ) : running ? (
      <View style={{ gap: spacing.sm }}>
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          {session.phase === 'running' ? (
            <Button label={t('activity.live.pause')} icon="pause" onPress={pause} style={{ flex: 1 }} testID="gps-pause" />
          ) : (
            <Button label={t('activity.live.resume')} icon="play" onPress={resume} style={{ flex: 1 }} testID="gps-resume" />
          )}
          <Button
            label={t('route.live.holdEnd')}
            accessibilityLabel={t('route.live.holdEndLabel')}
            icon="stop"
            variant="secondary"
            onPress={() => setHoldHint(true)}
            onLongPress={() => void finish()}
            style={{ flex: 1 }}
            testID="gps-stop"
          />
        </View>
        {holdHint ? (
          <AppText variant="caption" muted style={{ textAlign: 'center' }} testID="gps-hold-hint">
            {t('route.live.holdHint')}
          </AppText>
        ) : null}
      </View>
    ) : save.kind === 'saved' ? (
      <Button label={t('activity.live.view')} onPress={() => router.replace({ pathname: '/activity/details', params: { id: String(save.id) } })} testID="gps-view" />
    ) : null;

  const signalChip = (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${t(SIGNAL[signal].key)}${progress.accuracyM === null ? '' : ` · ${t('route.live.accuracy', { value: fmt(progress.accuracyM) })}`}`}
      testID="gps-signal">
      <Chip tone={SIGNAL[signal].tone} label={`GPS ${'●'.repeat(signal)}${'○'.repeat(3 - signal)}`} />
    </View>
  );

  const closeButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('common.close')}
      onPress={goBack}
      hitSlop={6}
      testID="gps-close"
      style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: session.phase === 'ready' ? colors.background : colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="close" color={colors.text} size={22} strokeWidth={2} />
    </Pressable>
  );

  const mapBlock = (height: number, rounded: boolean) =>
    shown !== null ? (
      <RouteMap
        points={shown.points}
        markers={shown.markers}
        markerLabel={(m) => markerText(m.distanceM)}
        network={mapsOn ? network : null}
        label={t('route.mapLabelUnit', { distance: distance.value, unit: distance.unit })}
        height={height}
        rounded={rounded}
        follow
        testID="gps-map"
      />
    ) : (
      <View style={{ height, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: gutter }}>
        <Icon name="gps" color={colors.textFaint} size={48} />
        {session.phase !== 'ready' ? (
          <AppText variant="label" muted testID="gps-waiting" style={{ textAlign: 'center' }}>
            {gps.state === 'recording' ? t('route.live.waitingFix') : t('route.live.unavailable')}
          </AppText>
        ) : null}
      </View>
    );

  const saveState =
    save.kind === 'saving' ? (
      <AppText variant="label" muted testID="gps-saving">
        {t('activity.live.saving')}
      </AppText>
    ) : save.kind === 'saved' ? (
      <Card tone="outline" testID="gps-saved">
        <AppText variant="label" muted>
          {t('activity.live.saved')}
        </AppText>
      </Card>
    ) : save.kind === 'short' ? (
      <Card tone="outline" testID="gps-short">
        <AppText variant="label" muted>
          {t('activity.live.tooShort')}
        </AppText>
      </Card>
    ) : save.kind === 'failed' ? (
      <AppText variant="label" color={colors.negative} testID="gps-failed">
        {notice === null ? t('activity.form.failed') : t(notice.key, notice.params)}
      </AppText>
    ) : null;

  const keepOpen = (
    <Card tone="outline">
      <AppText variant="label" muted>
        {t('route.live.keepOpen')}
      </AppText>
    </Card>
  );

  if (session.phase === 'ready') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }} testID="gps-activity">
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }} testID="screen-scroll">
          <View style={{ height: mapHeight + insets.top, backgroundColor: colors.surfaceAlt }}>
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>{mapBlock(mapHeight, false)}</View>
            <View style={{ position: 'absolute', top: insets.top + spacing.md, left: gutter, right: gutter, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              {closeButton}
              {signalChip}
            </View>
          </View>
          <View
            style={{
              marginTop: -24,
              flexGrow: 1,
              borderTopLeftRadius: radius.lg,
              borderTopRightRadius: radius.lg,
              backgroundColor: colors.sheet,
              paddingTop: spacing.xl,
              paddingHorizontal: gutter,
              paddingBottom: spacing.xxl,
              gap: spacing.lg,
            }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
              <AppText variant="label" muted numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ flexShrink: 1 }}>
                {`${t(`activity.type.${type}`)} · ${t('route.title')}`}
              </AppText>
              <LiveStatus phase={session.phase} testID="gps-status" />
            </View>
            <Card testID="gps-rationale">
              <AppText variant="cardTitle">{t('route.live.permissionTitle')}</AppText>
              <AppText variant="body" muted>
                {t('route.live.permissionBody')}
              </AppText>
              {blocked !== undefined ? (
                <AppText variant="label" color={colors.negative} testID={`gps-${gps.state}`}>
                  {t(blocked)}
                </AppText>
              ) : null}
            </Card>
            {keepOpen}
            {saveState}
          </View>
        </ScrollView>
        {footer ? <View style={{ paddingHorizontal: gutter, paddingBottom: insets.bottom + spacing.lg, paddingTop: spacing.md, backgroundColor: colors.sheet }}>{footer}</View> : null}
      </View>
    );
  }

  const typeName = t(`activity.type.${type}`);
  const statusLine = t(session.phase === 'paused' ? 'route.live.statusPaused' : session.phase === 'stopped' ? 'route.live.statusEnded' : 'route.live.statusRecording', { type: typeName });
  const dotColor = session.phase === 'running' ? colors.negative : session.phase === 'paused' ? colors.warning : colors.textFaint;
  const windowS = Math.round(ROLLING_SPEED_WINDOW_MS / 1000);
  const shownUnit = (measure: Measure | null): string => {
    const unit = measure?.unit ?? (pace ? formatPace(0, units).unit : formatSpeed(0, units, language).unit);
    return pace ? t('route.live.paceUnit', { unit }) : unit;
  };
  const comparison =
    paceValue === null || currentValue === null
      ? null
      : pace
        ? currentPaceSeconds !== null && paceSeconds !== null
          ? paceComparison(currentPaceSeconds, paceSeconds, unitLengthM(units))
          : null
        : currentSpeedMps !== null && speed !== null
          ? speedComparison(currentSpeedMps * 3.6, speed, unitLengthM(units))
          : null;
  const speedUnit = formatSpeed(0, units, language).unit;
  const comparisonText =
    comparison === null
      ? null
      : comparison.kind === 'same'
        ? t('route.live.onAverage')
        : pace
          ? t(comparison.kind === 'faster' ? 'route.live.paceFaster' : 'route.live.paceSlower', { amount: fmt(comparison.amount), unit: unitWord })
          : t(comparison.kind === 'faster' ? 'route.live.speedFaster' : 'route.live.speedSlower', { amount: fmt(comparison.amount, 1), unit: speedUnit });
  const still = session.phase === 'running' && currentValue === null && paceValue !== null;
  const calories = caloriesForActivity(hud.activeMinutes, session.startedAt ?? now, userData, weightKg, profile);
  const kcal = calories.estimate === null ? null : calories.estimate.totalKcal;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="gps-activity">
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + spacing.md, paddingHorizontal: gutter, paddingBottom: spacing.xxl, gap: spacing.lg }} testID="screen-scroll">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 }}>
          {closeButton}
          <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }} testID="gps-status">
            <View style={{ width: 10, height: 10, borderRadius: radius.pill, backgroundColor: dotColor }} />
            <AppText variant="bodyStrong" style={{ flexShrink: 1 }}>
              {statusLine}
            </AppText>
          </View>
        </View>

        <View style={{ alignItems: 'center' }} testID="gps-elapsed">
          <Num size={80} adjustsFontSizeToFit>
            {formatElapsed(hud.activeS)}
          </Num>
          <AppText variant="label" muted>
            {session.phase === 'paused' ? t('activity.live.paused') : t('route.live.time')}
          </AppText>
        </View>

        <Card style={{ gap: spacing.md }} testID="gps-pace-card">
          <View style={{ flexDirection: 'row', gap: spacing.md }}>
            <View style={{ flex: 1, minWidth: 0, gap: 4 }} testID="gps-current">
              <AppText variant="bodyStrong">{t(pace ? 'route.paceNow' : 'route.speedNow')}</AppText>
              <Num size={48} color={currentValue === null ? colors.textFaint : colors.text} adjustsFontSizeToFit>
                {currentValue === null ? '–' : currentValue.value}
              </Num>
              <AppText variant="label" muted>
                {currentValue === null ? t('route.live.notMoving') : t('route.live.lastWindow', { unit: shownUnit(currentValue), seconds: windowS })}
              </AppText>
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 4, paddingLeft: spacing.md, borderLeftWidth: 1, borderLeftColor: colors.border }} testID="gps-pace">
              <AppText variant="bodyStrong" color={colors.textMuted}>
                {t('route.average')}
              </AppText>
              {paceValue === null ? (
                <AppText variant="label" muted>
                  {t('route.needsDistanceUnit', { distance: `${needs.value} ${needs.unit}` })}
                </AppText>
              ) : (
                <>
                  <Num size={48} color={colors.textSoft} adjustsFontSizeToFit>
                    {paceValue.value}
                  </Num>
                  <AppText variant="label" muted>
                    {t('route.live.sinceStart', { unit: shownUnit(paceValue) })}
                  </AppText>
                </>
              )}
            </View>
          </View>
          {still ? (
            <AppText variant="label" soft testID="gps-still-text">
              {t(pace ? 'route.live.stillPace' : 'route.live.stillSpeed', { seconds: windowS })}
            </AppText>
          ) : comparisonText !== null ? (
            <AppText variant="label" soft testID="gps-compare">
              {comparisonText}
            </AppText>
          ) : null}
        </Card>

        {still ? <NoteBox icon="clock" tone="warning" title={t('route.live.stillTitle')} body={t('route.live.stillBody')} testID="gps-still" /> : null}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
          <Tile label={t('route.distance')} testID="gps-distance">
            <Num size={32} adjustsFontSizeToFit unit={distance.unit} unitSize={16} unitColor={colors.textMuted}>
              {distance.value}
            </Num>
          </Tile>
          <Tile label={t('route.live.heartRate')} note={running && heartRate === null ? t('activity.live.noHrYet') : zone !== null && zone > 0 ? t(ZONE_KEYS[zone - 1] ?? 'activity.live.noZone') : t('activity.live.noZone')} testID="gps-hr">
            <Num size={32} adjustsFontSizeToFit color={zoneColor} unit={heartRate === null ? undefined : t('unit.bpm')} unitSize={16} unitColor={colors.textMuted}>
              {heartRate === null ? '–' : fmt(heartRate)}
            </Num>
          </Tile>
          <Tile label={t('activity.live.load')} note={hud.projectedDayLoad === null ? undefined : t('route.live.loadToday', { value: formatLoad(hud.projectedDayLoad, language) })} testID="gps-load">
            <Num size={32} adjustsFontSizeToFit color={colors.metric.loadBright} accessibilityLabel={`${t('activity.live.load')} ${hud.load === null ? t('activity.live.noHrYet') : formatLoad(hud.load, language)}`}>
              {formatLoad(hud.load, language)}
            </Num>
          </Tile>
          <Tile label={t('calories.title')} note={kcal === null ? t('route.live.noEstimate') : t('route.live.estimate')} testID="gps-calories">
            <Num size={32} adjustsFontSizeToFit unit={kcal === null ? undefined : t('calories.unit')} unitSize={16} unitColor={colors.textMuted}>
              {kcal === null ? '–' : fmt(kcal)}
            </Num>
          </Tile>
        </View>

        <Card style={{ gap: spacing.md }}>
          <AppText variant="label" muted style={{ fontWeight: '600' }}>
            {t('route.live.zone')}
          </AppText>
          <ZoneStrip zone={heartRate === null ? null : zone} testID="gps-zones" />
          {targetsHidden ? null : <BuzzChip prefs={userData.loadBuzz} aim={aimAt(days, days.length - 1, userData)} todayKey={unixToIsoDate(now, deviceTzOffsetS(new Date(now * 1000)))} testID="gps-buzz" />}
        </Card>

        <View style={{ borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surfaceAlt }}>
          {mapBlock(MAP_HEIGHT_DP, true)}
          <View style={{ position: 'absolute', top: spacing.sm, left: spacing.sm }}>{signalChip}</View>
        </View>
        {mapsOn ? null : (
          <AppText variant="caption" muted testID="gps-map-off">
            {t('route.live.mapOff')}
          </AppText>
        )}

        {lastSplits.length > 0 ? (
          <View testID="gps-splits">
            <ListGroup title={t('route.splits')}>
              {lastSplits.map((split) => (
                <View key={split.index} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 56 }}>
                  <AppText variant="body">{t('route.splitLabelUnit', { unit: unitWord, index: split.index })}</AppText>
                  <Num size={22}>{formatElapsed(split.durationS)}</Num>
                </View>
              ))}
            </ListGroup>
          </View>
        ) : null}

        <View style={{ gap: spacing.xs }}>
          {progress.accuracyM !== null ? (
            <AppText variant="caption" muted testID="gps-accuracy">
              {t('route.live.accuracy', { value: fmt(progress.accuracyM) })}
            </AppText>
          ) : null}
          {progress.rejected > 0 ? (
            <AppText variant="caption" muted testID="gps-skipped">
              {t('route.live.skipped', { count: progress.rejected })}
            </AppText>
          ) : null}
          {gps.state === 'unavailable' ? (
            <AppText variant="caption" color={colors.negative} testID="gps-lost">
              {t('route.live.unavailable')}
            </AppText>
          ) : null}
        </View>

        {keepOpen}
        {saveState}
      </ScrollView>
      {footer ? <View style={{ paddingHorizontal: gutter, paddingBottom: insets.bottom + spacing.lg, paddingTop: spacing.md, backgroundColor: colors.background }}>{footer}</View> : null}
    </View>
  );
}

function Tile({ label, note, children, testID }: { label: string; note?: string; children: ReactNode; testID: string }) {
  return (
    <Card style={{ flexGrow: 1, flexBasis: '40%', minWidth: 0, gap: 4, paddingVertical: spacing.md }} testID={testID}>
      <AppText variant="label" muted numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {label}
      </AppText>
      {children}
      {note === undefined ? null : (
        <AppText variant="caption" muted>
          {note}
        </AppText>
      )}
    </Card>
  );
}
