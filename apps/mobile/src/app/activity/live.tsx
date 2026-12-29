import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { formatElapsed, parseActivityType } from '@/data/activityDerived';
import type { LockScreenContent } from '@/data/lockScreenSet';
import { closedPauseSeconds } from '@/data/liveSession';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { useAppData } from '@/data/context';
import { caloriesForActivity } from '@/data/energyDerived';
import { useWeightKg } from '@/data/useWeight';
import { aimAt, loadTargetView } from '@/data/loadDerived';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { formatClock, formatNumber } from '@/lib/format';
import { readLiveDraft } from '@/lib/liveDraftStore';
import { lockScreen } from '@/lib/lockScreenNative';
import { formatLoad, LOAD_DISPLAY_MAX, toDisplayLoadOrNull } from '@/lib/loadDisplay';
import { BuzzChip, LiveControls, LiveStatus, ZoneStrip } from '@/ui/activity/LiveParts';
import { ProgressBar } from '@/ui/activity/parts';
import { nowSeconds, useLiveRecording } from '@/ui/activity/useLiveRecording';
import { WalkingSteps } from '@/ui/activity/WalkingSteps';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { PARITY } from '@/ui/parity';
import { Ring } from '@/ui/Ring';
import { Screen } from '@/ui/Screen';
import { ScoreRing } from '@/ui/ScoreRing';
import { StrengthLockScreenSync, type LockScreenHandlers } from '@/ui/strength/StrengthLockScreenSync';
import { spacing, useTheme } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

const ZONE_KEYS = ['zone.1', 'zone.2', 'zone.3', 'zone.4', 'zone.5'] as const;
const HR_RING = 236;
const NO_ACTIONS: LockScreenHandlers = { setDone: () => undefined, skipRest: () => undefined, restEnd: () => undefined };

export default function LiveActivityScreen() {
  const { days, notice, userData, profile, cycle } = useAppData();
  const weightKg = useWeightKg();
  const { t, language, reason } = useT();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ type?: string; start?: string; live?: string; restore?: string }>();
  const [restore] = useState(() => (params.restore === '1' ? readLiveDraft(nowSeconds()) : null));
  const type = restore?.type ?? parseActivityType(params.type);
  const { session, save, running, send, begin, finish, ref, heartRate, hud, now, restored } = useLiveRecording(type, { adoptLive: params.live === '1', restore });
  const beginRef = useRef(begin);
  beginRef.current = begin;
  const autoStarted = useRef(false);

  useEffect(() => {
    if (params.start !== '1' || autoStarted.current) return;
    autoStarted.current = true;
    void beginRef.current();
  }, [params.start]);

  const typeLabel = t(`activity.type.${type}`);
  const clockFrom = session.startedAt === null ? 0 : (session.startedAt + closedPauseSeconds(session)) * 1000;
  const lockContent = useMemo<LockScreenContent | null>(
    () =>
      !running || !lockScreen.available()
        ? null
        : {
            sessionName: '',
            title: typeLabel,
            line: t(session.phase === 'paused' ? 'activity.live.notice.paused' : 'activity.live.notice.running'),
            restState: 'idle',
            restEndsAtMs: 0,
            restOverLabel: '',
            setDoneLabel: null,
            skipRestLabel: null,
            channelName: t('strength.lock.channel'),
            elapsedFromMs: session.phase === 'running' ? clockFrom : 0,
          },
    [running, typeLabel, session.phase, clockFrom, t],
  );

  const zone = hud.zone;
  const zoneColor = zone !== null && zone > 0 ? colors.zones[zone - 1] : undefined;
  const targetsHidden = loadTargetsHidden(userData.pregnancyPrefs, cycle);
  const aim = targetsHidden ? null : aimAt(days, days.length - 1, userData);
  const status = loadTargetView(hud.projectedDayLoad, aim)?.status ?? null;
  const calories = caloriesForActivity(hud.activeMinutes, session.startedAt ?? now, userData, weightKg, profile);
  const fmt = (v: number, d = 0): string => formatNumber(v, d, language);
  const noHr = t('activity.live.noHrYet');

  const footer =
    session.phase === 'ready' ? (
      <Button label={t('activity.live.start')} icon="play" onPress={() => void begin()} testID="live-begin" />
    ) : running ? (
      <LiveControls
        phase={session.phase}
        onPause={() => send({ kind: 'pause', at: nowSeconds() })}
        onResume={() => send({ kind: 'resume', at: nowSeconds() })}
        onStop={() => void finish()}
        testIDPrefix="live"
      />
    ) : save.kind === 'saved' ? (
      <Button label={t('activity.live.view')} onPress={() => router.replace({ pathname: '/activity/details', params: { id: String(save.id) } })} testID="live-view" />
    ) : null;

  const zoneText =
    running && heartRate === null ? t('activity.live.waiting') : zone !== null && zone > 0 ? t(ZONE_KEYS[zone - 1] ?? 'activity.live.noZone') : t('activity.live.noZone');

  return (
    <Screen tint={session.phase === 'running' ? 'recoveryHigh' : 'load'} testID="live-activity" gap={spacing.xl} footer={footer}>
      <TopBar
        close
        back={false}
        center={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <AppText variant="label" muted numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ flexShrink: 1 }}>
              {typeLabel}
            </AppText>
            <LiveStatus phase={session.phase} testID="live-status" />
          </View>
        }
        right={
          <Num size={28} testID="live-elapsed" accessibilityLabel={`${session.phase === 'paused' ? t('activity.live.paused') : t('activity.live.elapsed')} ${formatElapsed(hud.activeS)}`}>
            {formatElapsed(hud.activeS)}
          </Num>
        }
      />

      {restored && running && session.startedAt !== null ? (
        <AppText variant="label" muted testID="live-restored">
          {t('activity.live.restored', { time: formatClock(session.startedAt, deviceTzOffsetS(new Date(session.startedAt * 1000))) })}
        </AppText>
      ) : null}

      <View style={{ alignItems: 'center', gap: spacing.sm }}>
        <Ring fraction={heartRate === null || ref.max <= 0 ? null : heartRate / ref.max} color={zoneColor ?? colors.textMuted} size={HR_RING} strokeWidth={12} testID="live-hr-ring">
          <View style={{ alignItems: 'center', gap: 2 }}>
            <Icon name="heart" color={colors.metric.readinessLow} fill={colors.metric.readinessLow} size={28} />
            <Num size={96} color={zoneColor} testID="live-hr" accessibilityLabel={heartRate === null ? noHr : `${fmt(heartRate)} ${t('unit.bpm')}`}>
              {heartRate !== null ? fmt(heartRate) : '–'}
            </Num>
            <AppText variant="label" muted>
              {t('unit.bpm')}
            </AppText>
          </View>
        </Ring>
        <AppText variant="name" testID="live-zone" color={zoneColor} muted={zone === null || zone === 0}>
          {zoneText}
        </AppText>
      </View>

      {type === 'walking' && running ? <WalkingSteps paused={session.phase === 'paused'} now={now} /> : null}

      <View style={{ gap: spacing.sm }}>
        <ZoneStrip zone={heartRate === null ? null : zone} testID="live-zones" />
        <AppText variant="caption" muted style={{ textAlign: 'center' }}>
          {ref.zoneFloors ? t('profile.zones.liveCustom', { floors: ref.zoneFloors.map((f) => fmt(f)).join(' · ') }) : t('activity.live.maxHr', { rest: fmt(ref.rest), value: fmt(ref.max) })}
        </AppText>
      </View>

      {session.phase !== 'ready' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', gap: spacing.lg }}>
          <View testID="live-load">
            <ScoreRing
              label={t('activity.live.load')}
              sublabel={t('activity.live.load')}
              value={toDisplayLoadOrNull(hud.load)}
              reason={hud.loadReason}
              max={LOAD_DISPLAY_MAX}
              level={PARITY.load}
              size={130}
              strokeWidth={9}
              numberSize={44}
              color={colors.metric.load}
              showLabel={false}
            />
          </View>
          <View style={{ gap: spacing.md, flexShrink: 1 }}>
            <HudStat label={t('calories.title')} value={calories.estimate === null ? reason(calories.reason) : fmt(calories.estimate.totalKcal)} unit={calories.estimate === null ? undefined : t('calories.unit')} testID="live-calories" />
            <HudStat label={t('loadx.hr.avg')} value={hud.avgHr === null ? noHr : fmt(hud.avgHr)} unit={hud.avgHr === null ? undefined : t('unit.bpm')} testID="live-avg" />
            <HudStat label={t('loadx.hr.max')} value={hud.maxHr === null ? noHr : fmt(hud.maxHr)} unit={hud.maxHr === null ? undefined : t('unit.bpm')} testID="live-max" />
          </View>
        </View>
      ) : null}

      <Card testID="live-target">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }} testID="live-target-header">
          <AppText variant="cardTitle" style={{ flex: 1, minWidth: 0 }}>
            {t('activity.live.target.title')}
          </AppText>
        </View>
        {targetsHidden ? (
          <AppText variant="label" muted testID="live-target-hidden">
            {t('loadTarget.hidden.body')}
          </AppText>
        ) : aim === null ? (
          <>
            <Chip tone="warning" label={t('range.calibrating')} />
            <AppText variant="label" muted>
              {t('activity.live.target.noBand')}
            </AppText>
          </>
        ) : hud.projectedDayLoad === null ? (
          <AppText variant="label" muted testID="live-target-none">
            {t('activity.live.target.noDay', { low: formatLoad(aim.low, language), high: formatLoad(aim.high, language) })}
          </AppText>
        ) : (
          <>
            <Num size={40} color={colors.metric.loadBright} testID="live-target-value">
              {formatLoad(hud.projectedDayLoad, language)}
            </Num>
            <ProgressBar fraction={aim.high > 0 ? hud.projectedDayLoad / aim.high : 0} color={colors.metric.loadBright} label={t('activity.live.target.title')} />
            {status === null ? null : <Chip tone={status === 'within' ? 'positive' : 'info'} label={t(`range.${status}`, { low: formatLoad(aim.low, language), high: formatLoad(aim.high, language) })} />}
            <AppText variant="caption" muted>
              {t('activity.live.target.body')}
            </AppText>
          </>
        )}
        {targetsHidden ? null : <BuzzChip prefs={userData.loadBuzz} aim={aim} todayKey={unixToIsoDate(now, deviceTzOffsetS(new Date(now * 1000)))} testID="live-buzz" />}
      </Card>

      {save.kind === 'saving' ? (
        <AppText variant="label" muted testID="live-saving">
          {t('activity.live.saving')}
        </AppText>
      ) : save.kind === 'saved' ? (
        <Card tone="outline" testID="live-saved">
          <AppText variant="label" muted>
            {t('activity.live.saved')}
          </AppText>
        </Card>
      ) : save.kind === 'short' ? (
        <Card tone="outline" testID="live-short">
          <AppText variant="label" muted>
            {t('activity.live.tooShort')}
          </AppText>
        </Card>
      ) : save.kind === 'failed' ? (
        <AppText variant="label" color={colors.negative} testID="live-failed">
          {notice === null ? t('activity.form.failed') : t(notice.key, notice.params)}
        </AppText>
      ) : null}
      <StrengthLockScreenSync content={lockContent} handlers={NO_ACTIONS} />
    </Screen>
  );
}

function HudStat({ label, value, unit, testID }: { label: string; value: string; unit?: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 2 }} testID={testID}>
      <AppText variant="label" muted>
        {label}
      </AppText>
      {unit === undefined ? (
        <AppText variant="label" muted>
          {value}
        </AppText>
      ) : (
        <Num size={40} unit={unit} unitSize={16} unitColor={colors.textMuted}>
          {value}
        </Num>
      )}
    </View>
  );
}
