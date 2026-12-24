import { lowConfidenceReps, type LoadReference } from '@openhoop/analytics';
import type { SessionExercise, StrengthSession, StrengthSet, UpNext } from '@openhoop/core';
import { router } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { AppState, Pressable, View } from 'react-native';

import { useAppData, useLive, useRawLive } from '@/data/context';
import { REST_IDLE, REST_STEP_S, restBuzzDue, restReducer, restView, type RestEvent, type RestTimer } from '@/data/restTimer';
import {
  REST_OPTIONS_S,
  STRENGTH_LIMITS,
  activeSession,
  durationS,
  expandPlan,
  formatClockTimer,
  groupExercises,
  isWristQuiet,
  nextSetOf,
  phaseChangeVolumeKg,
  phaseOf,
  planned,
  sessionLoad,
  sessionTotals,
  type SessionLoad,
  stepDraftValue,
  suggestReps,
  validateSetDraft,
  weightInputText,
  type ExerciseGroup,
  type ExerciseRef,
  type RestSeconds,
  type SetDraft,
  type SetField,
  type SetPhase,
} from '@/data/strength';
import type { HeartRatePoint, SetMotionView, Units } from '@/data/types';
import { lockScreenContent } from '@/data/lockScreenSet';
import type { TranslationKey } from '@/i18n';
import { lockScreen } from '@/lib/lockScreenNative';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS } from '@/lib/dates';
import { formatClock } from '@/lib/format';
import { feel } from '@/lib/haptics';
import { toDisplayLoad } from '@/lib/loadDisplay';
import { refused } from '@/lib/refusal';
import { weightIn } from '@/lib/units';
import { ProgressBar } from '@/ui/activity/parts';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip, Pill } from '@/ui/Chip';
import { Button, Field } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { Pop } from '@/ui/Pop';
import { useLayout } from '@/ui/layout';
import { ToggleRow } from '@/ui/manage/rows';
import { Num } from '@/ui/Num';
import { Section } from '@/ui/Section';
import { StatGrid, GridTile } from '@/ui/StatGrid';
import { NumberStepper } from '@/ui/strength/NumberStepper';
import { ExercisePicker, StrengthPage, planSummaryText, useStrengthLabels } from '@/ui/strength/parts';
import { BandMark, SetEditSheet } from '@/ui/strength/SetEditSheet';
import { SetTypeLegend, SetTypeMark, SetTypeSheet } from '@/ui/strength/SetType';
import { StrengthLockScreenSync, type LockScreenHandlers } from '@/ui/strength/StrengthLockScreenSync';
import { useSessionHeartRate } from '@/ui/strength/useSessionHeartRate';
import { referenceKey, useLoadReference } from '@/ui/strength/useSessionLoads';
import { goBack } from '@/ui/TopBar';
import { radius, spacing, useTheme } from '@/ui/theme';

const STACK_BELOW_DP = 380;

function useNowMs(intervalMs = 1000, enabled = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs, enabled]);
  return now;
}

const ElapsedHeader = memo(function ElapsedHeader({ session, elapsedLabel }: { session: StrengthSession; elapsedLabel: string }) {
  const nowMs = useNowMs(1000, true);
  const elapsed = formatClockTimer(durationS(session, Math.floor(nowMs / 1000)));
  return (
    <View testID="live-elapsed" accessible accessibilityRole="header" accessibilityLabel={`${session.name}, ${elapsedLabel} ${elapsed}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
        <AppText variant="screenTitle" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} ellipsizeMode="tail" style={{ flexShrink: 1 }}>
          {session.name}
        </AppText>
        <AppText variant="screenTitle" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ flexShrink: 0 }}>
          {` · ${elapsed}`}
        </AppText>
      </View>
    </View>
  );
});

function useRestTimer(onEnd: () => void): { timer: RestTimer; dispatch: (event: RestEvent) => void; tick: (atMs: number) => void } {
  const [timer, setTimer] = useState<RestTimer>(REST_IDLE);
  const latest = useRef(timer);
  const ended = useRef(onEnd);
  ended.current = onEnd;
  const tick = useRef((atMs: number): void => {
    const before = latest.current;
    const after = restReducer(before, { kind: 'tick', atMs });
    if (after === before) return;
    latest.current = after;
    setTimer(after);
    if (restBuzzDue(before, after, atMs)) ended.current();
  }).current;
  const running = timer.status === 'running';
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(id);
  }, [running, tick]);
  const dispatch = useCallback((event: RestEvent): void => {
    const next = restReducer(latest.current, event);
    latest.current = next;
    setTimer(next);
  }, []);
  return { timer, dispatch, tick };
}

const LOAD_STEP_S = 15;
const NO_LOAD: SessionLoad = { value: null, reason: 'no-data' };

function useLiveLoad(session: StrengthSession | null, heartRate: readonly HeartRatePoint[], nowMs: number, referenceAt: (atS: number) => LoadReference): SessionLoad {
  const startedAt = session?.startedAt ?? 0;
  const reference = referenceAt(startedAt);
  const refKey = referenceKey(reference);
  const endS = Math.max(startedAt + 1, Math.floor(nowMs / 1000 / LOAD_STEP_S) * LOAD_STEP_S);
  const cache = useRef<{ points: readonly HeartRatePoint[]; startedAt: number; endS: number; referenceKey: string; value: SessionLoad } | null>(null);
  if (session === null) return NO_LOAD;
  const cached = cache.current;
  if (cached !== null && cached.points === heartRate && cached.startedAt === startedAt && cached.endS === endS && cached.referenceKey === refKey) return cached.value;
  const value = sessionLoad(heartRate, { start: startedAt, end: endS }, reference);
  cache.current = { points: heartRate, startedAt, endS, referenceKey: refKey, value };
  return value;
}

const LiveLoadTile = memo(function LiveLoadTile({
  session,
  heartRate,
  referenceAt,
}: {
  session: StrengthSession;
  heartRate: readonly HeartRatePoint[];
  referenceAt: (atS: number) => LoadReference;
}) {
  const { t } = useT();
  const labels = useStrengthLabels();
  const nowMs = useNowMs(LOAD_STEP_S * 1000, heartRate.length > 0);
  const load = useLiveLoad(session, heartRate, nowMs, referenceAt);
  return (
    <GridTile
      label={t('strength.live.load')}
      value={load.value === null ? null : labels.num(toDisplayLoad(load.value), 0)}
      missing={t(liveLoadMissing(load.reason))}
      caption={t('strength.live.loadNote')}
      testID="live-load"
    />
  );
});

const RestTimerCard = memo(function RestTimerCard({
  timer,
  restS,
  setRestS,
  buzzOnRest,
  setBuzzOnRest,
  connected,
  dispatch,
}: {
  timer: RestTimer;
  restS: RestSeconds;
  setRestS: (s: RestSeconds) => void;
  buzzOnRest: boolean;
  setBuzzOnRest: (v: boolean) => void;
  connected: boolean;
  dispatch: (event: RestEvent) => void;
}) {
  const { t } = useT();
  const { colors } = useTheme();
  const nowMs = useNowMs(500, timer.status === 'running');
  const rest = restView(timer, nowMs);
  return (
    <Card testID="live-rest">
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap' }}>
        <View style={{ gap: 4 }}>
          <AppText variant="label" muted>
            {t('strength.live.rest')}
          </AppText>
          <Num size={48} testID="live-rest-value">
            {rest.remainingS === null ? '–' : formatClockTimer(rest.remainingS)}
          </Num>
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          {([-1, 1] as const).map((direction) => (
            <Pressable
              key={direction}
              testID={direction < 0 ? 'live-rest-minus' : 'live-rest-plus'}
              accessibilityRole="button"
              accessibilityLabel={t(direction < 0 ? 'strength.live.restLessLabel' : 'strength.live.restMoreLabel', { seconds: REST_STEP_S })}
              accessibilityState={{ disabled: rest.status !== 'running' }}
              disabled={rest.status !== 'running'}
              onPress={() => dispatch({ kind: 'adjust', atMs: Date.now(), deltaS: direction * REST_STEP_S })}
              style={({ pressed }) => ({
                minHeight: 44,
                minWidth: 64,
                paddingHorizontal: spacing.md,
                borderRadius: radius.pill,
                backgroundColor: colors.surfaceAlt,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: rest.status !== 'running' ? 0.4 : pressed ? 0.7 : 1,
              })}>
              <AppText variant="name">{t(direction < 0 ? 'strength.live.restLess' : 'strength.live.restMore', { seconds: REST_STEP_S })}</AppText>
            </Pressable>
          ))}
        </View>
      </View>
      <ProgressBar fraction={rest.fraction} color={colors.metric.loadBright} label={t('strength.live.rest')} />
      <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
        {REST_OPTIONS_S.map((seconds) => (
          <Pill key={seconds} label={t('strength.live.restOption', { seconds })} selected={restS === seconds} onPress={() => setRestS(seconds)} testID={`live-rest-${seconds}`} />
        ))}
      </View>
      <AppText variant="caption" muted testID="live-rest-state" accessibilityLiveRegion="polite">
        {rest.status === 'idle' ? t('strength.live.restIdle') : rest.status === 'running' ? t('strength.live.restRunning') : t('strength.live.restDone')}
      </AppText>
      {rest.status !== 'idle' ? <Button label={t('strength.live.restSkip')} variant="tertiary" onPress={() => dispatch({ kind: 'skip' })} testID="live-rest-skip" /> : null}
      <ToggleRow
        title={t('strength.live.buzz')}
        subtitle={connected ? t('strength.live.buzzOn') : t('strength.live.buzzOff')}
        value={buzzOnRest}
        onChange={setBuzzOnRest}
        testID="live-rest-buzz"
      />
    </Card>
  );
});

function liveLoadMissing(reason: string | null): TranslationKey {
  if (reason === 'low-coverage') return 'strength.live.loadLow';
  if (reason === 'missing-signal') return 'strength.load.missing';
  return 'strength.live.loadNone';
}

function useMotionText(): (view: SetMotionView | undefined, highRate: boolean, wristQuiet: boolean, warmup: boolean) => string | null {
  const { t } = useT();
  const labels = useStrengthLabels();
  return (view, highRate, wristQuiet, warmup) => {
    if (view === undefined) return null;
    if (view.status === 'readable' && view.repsDetected !== null) {
      if (warmup) return t('strength.motion.lineWarmup', { reps: view.repsDetected });
      const values = { reps: view.repsDetected, tut: Math.round(view.tutS ?? 0), tempo: labels.num(view.tempoS ?? 0, 1) };
      return t(lowConfidenceReps(view.repsDetected) ? 'strength.motion.lineFew' : 'strength.motion.line', values);
    }
    if (wristQuiet) return null;
    if (view.status === 'unreadable') return t('strength.motion.unreadable');
    if (view.status === 'unmatched') return t('strength.motion.unmatched');
    return highRate ? t('strength.motion.none') : null;
  };
}

const LIVE_REPS_MS = 5_000;

function upNextOf(group: ExerciseGroup<SessionExercise>, sets: readonly StrengthSet[], drafts: Readonly<Record<string, SetDraft>>, phases: Readonly<Record<string, SetPhase>>, units: Units): UpNext | null {
  const next = nextSetOf(group, sets, drafts, phases, units);
  if (next === null) return null;
  const checked = validateSetDraft(next.draft, units, next.storedKg);
  return { exerciseKey: next.key, weightKg: checked.ok ? checked.value.weightKg : null, phase: next.phase };
}

type TypeTarget = { kind: 'logged'; set: StrengthSet; n: number; name: string } | { kind: 'next'; slot: string; phase: SetPhase; n: number; name: string; draft: SetDraft };
const STREAM_RESUME_MS = 15_000;

export default function StrengthLiveScreen() {
  const { t } = useT();
  const { colors } = useTheme();
  const { narrow, width } = useLayout();
  const stackSteppers = narrow || width < STACK_BELOW_DP;
  const { strength, strengthActions, startLive, stopLive, device, bandActions, motion, motionActions, userData } = useAppData();
  const live = useLive();
  const raw = useRawLive();
  const motionText = useMotionText();
  const labels = useStrengthLabels();
  const session = activeSession(strength.sessions);
  const referenceAt = useLoadReference();
  const connected = device.connection === 'connected';

  const [drafts, setDrafts] = useState<Record<string, SetDraft>>({});
  const [invalid, setInvalid] = useState<Record<string, SetField[]>>({});
  const [phases, setPhases] = useState<Record<string, SetPhase>>({});
  const [typeTarget, setTypeTarget] = useState<TypeTarget | null>(null);
  const [editing, setEditing] = useState<{ set: StrengthSet; n: number } | null>(null);
  const [picking, setPicking] = useState(false);
  const [restS, setRestS] = useState<RestSeconds>(90);
  const [buzzOnRest, setBuzzOnRest] = useState(false);
  const [current, setCurrent] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seenSets] = useState(() => new Set(session?.sets.map((set) => set.id) ?? []));
  const logging = useRef(false);
  const lockLogged = useRef<string | null>(null);
  const setCount = session?.sets.length ?? 0;
  useEffect(() => {
    lockLogged.current = null;
  }, [setCount]);
  const buzzWanted = useRef(false);
  buzzWanted.current = buzzOnRest && connected;
  const { timer, dispatch, tick } = useRestTimer(() => {
    if (buzzWanted.current) void bandActions.buzzIfConnected?.('target');
  });
  const heartRate = useSessionHeartRate(session, live.active ? live.heartRate : null, live.active ? live.updatedAt : null);
  const [bandReps, setBandReps] = useState<number | null>(null);
  const motionOn = motion.highRate && session !== null;
  const autoSetsOn = motionOn && motion.autoSets;
  const loggedCount = session?.sets.length ?? 0;
  const shownSet = useRef<UpNext | null>(null);
  const newest = session?.sets.reduce<StrengthSet | null>((latest, set) => (latest === null || set.id > latest.id ? set : latest), null) ?? null;
  const seenSet = useRef(newest?.id ?? 0);
  const newestKey = newest?.source === 'band' ? newest.exerciseKey : null;
  const newestAt = session === null || newestKey === null ? -1 : groupExercises(session.exercises).findIndex((group) => group.exerciseKey === newestKey);
  const newestId = newest?.id ?? 0;
  useEffect(() => {
    if (newestId <= seenSet.current) return;
    seenSet.current = newestId;
    if (newestAt >= 0) setCurrent(newestAt);
  }, [newestId, newestAt]);
  useEffect(() => {
    if (!motionOn) {
      setBandReps(null);
      return undefined;
    }
    let cancelled = false;
    const poll = (): void => {
      if (AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
      if (autoSetsOn) {
        setBandReps(null);
        void motionActions.detectSets(shownSet.current);
        return;
      }
      void motionActions.liveReps().then((reps) => {
        if (!cancelled) setBandReps(reps);
      });
    };
    poll();
    const id = setInterval(poll, LIVE_REPS_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [motionOn, autoSetsOn, loggedCount, motionActions]);
  const streamSeconds = useRef<number | null>(null);
  streamSeconds.current = raw.imu?.seconds ?? null;
  useEffect(() => {
    if (!motionOn) return undefined;
    let last = streamSeconds.current;
    const id = setInterval(() => {
      const now = streamSeconds.current;
      if (now === null || now === last) void motionActions.resumeStream();
      last = now;
    }, STREAM_RESUME_MS);
    return () => clearInterval(id);
  }, [motionOn, motionActions]);
  const startedLiveHere = useRef(false);
  const stopLiveRef = useRef(stopLive);
  stopLiveRef.current = stopLive;
  useEffect(
    () => () => {
      if (startedLiveHere.current) {
        startedLiveHere.current = false;
        void stopLiveRef.current();
      }
    },
    [],
  );

  if (session === null) {
    return (
      <StrengthPage title={t('strength.live.title')} testID="strength-live" close>
        <Card>
          <AppText variant="title">{t('strength.live.none')}</AppText>
          <AppText variant="body" muted testID="live-none">
            {t('strength.live.noneBody')}
          </AppText>
        </Card>
      </StrengthPage>
    );
  }

  const total = session.sets.length;
  const exercises = groupExercises(session.exercises);
  const index = Math.min(current, Math.max(0, exercises.length - 1));
  const exercise: ExerciseGroup<SessionExercise> | undefined = exercises[index];
  const upNext: ExerciseGroup<SessionExercise> | undefined = exercises[index + 1];
  shownSet.current = exercise === undefined ? null : upNextOf(exercise, session.sets, drafts, phases, labels.units);
  const firstOf = (group: ExerciseGroup<SessionExercise>): SessionExercise | undefined => group.items[0];
  const groupName = (group: ExerciseGroup<SessionExercise>): string => {
    const first = firstOf(group);
    return first === undefined ? group.exerciseKey : labels.nameOf(first.exerciseKey, first.exerciseName);
  };
  const loggedOf = (key: string): StrengthSet[] => session.sets.filter((set) => set.exerciseKey === key);
  const volume = labels.volume(sessionTotals(session.sets).volumeKg);
  const weightStep = labels.units === 'imperial' ? 5 : 2.5;
  const weightLimits = { min: 0, max: Math.floor(weightIn(STRENGTH_LIMITS.weightKg.max, labels.units)) };
  const hrShown = live.active && live.heartRate !== null ? live.heartRate : null;

  const patchDraft = (key: string, base: SetDraft, change: Partial<SetDraft>): void => {
    setDrafts((existing) => ({ ...existing, [key]: { ...(existing[key] ?? base), ...change } }));
    setInvalid((existing) => ({ ...existing, [key]: [] }));
  };

  const clearPhases = (key: string): void => {
    setPhases((existing) => Object.fromEntries(Object.entries(existing).filter(([slot]) => !slot.startsWith(`${key}:`))));
  };

  const removeLogged = async (key: string, id: number): Promise<void> => {
    seenSets.delete(id);
    clearPhases(key);
    await strengthActions.removeSet(id);
  };

  const log = async (key: string, name: string, muscle: ExerciseRef['muscle'], draft: SetDraft, storedKg: number, phase: SetPhase): Promise<boolean> => {
    if (logging.current) return false;
    const result = validateSetDraft(draft, labels.units, storedKg);
    if (!result.ok) {
      refused();
      setInvalid((existing) => ({ ...existing, [key]: result.invalid }));
      return false;
    }
    logging.current = true;
    setBusy(true);
    const saved = await strengthActions.logSet(session.id, { exerciseKey: key, exerciseName: name, muscle, ...result.value, phase }).finally(() => {
      logging.current = false;
      setBusy(false);
    });
    if (!saved) return false;
    void feel('done');
    clearPhases(key);
    setDrafts((existing) => Object.fromEntries(Object.entries(existing).filter(([other]) => other !== key)));
    setInvalid((existing) => ({ ...existing, [key]: [] }));
    dispatch({ kind: 'start', atMs: Date.now(), seconds: restS });
    return true;
  };

  const stopLiveIfStartedHere = async (): Promise<void> => {
    if (startedLiveHere.current) {
      startedLiveHere.current = false;
      await stopLive();
    }
  };

  const finish = async (): Promise<void> => {
    setBusy(true);
    const done = await strengthActions.finishSession(session.id);
    setBusy(false);
    if (!done) return;
    await stopLiveIfStartedHere();
    router.replace({ pathname: '/strength/summary', params: { id: String(session.id) } });
  };

  const discard = async (): Promise<void> => {
    setConfirmDiscard(false);
    if (await strengthActions.removeSession(session.id)) {
      await stopLiveIfStartedHere();
      goBack();
    }
  };

  const add = async (ref: ExerciseRef): Promise<void> => {
    setPicking(false);
    if (await strengthActions.addSessionExercise(session.id, planned(ref))) setCurrent(exercises.length);
  };

  const removeGroup = async (group: ExerciseGroup<SessionExercise>): Promise<void> => {
    for (const item of group.items) await strengthActions.removeSessionExercise(item.id);
  };

  const saveType = (phase: SetPhase): void => {
    const target = typeTarget;
    setTypeTarget(null);
    if (target === null) return;
    if (target.kind === 'logged') {
      if (phaseOf(target.set.phase) !== phase) void strengthActions.setSetPhase(target.set.id, phase);
      return;
    }
    setPhases((existing) => ({ ...existing, [target.slot]: phase }));
  };

  const typeContext = (target: TypeTarget): string => {
    if (target.kind === 'logged') {
      const phase = phaseOf(target.set.phase);
      return t('strength.setType.logged', {
        name: target.name,
        set: t(`strength.phase.numbered.${phase}`, { n: target.n }),
        reps: target.set.reps,
        weight: labels.weightText(target.set.weightKg),
        time: formatClock(target.set.doneAt, deviceTzOffsetS(new Date(target.set.doneAt * 1000))),
      });
    }
    return t('strength.setType.planned', {
      name: target.name,
      set: t(`strength.phase.numbered.${target.phase}`, { n: target.n }),
      reps: target.draft.reps,
      weight: `${target.draft.weight} ${labels.unit}`,
    });
  };

  const hero = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
      <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
        {exercise !== undefined ? (
          <>
            <AppText variant="label" color={colors.info} testID="live-position">
              {t('strength.live.exerciseOf', { n: index + 1, total: exercises.length })}
            </AppText>
            <AppText variant="title" testID="live-exercise-name">
              {groupName(exercise)}
            </AppText>
          </>
        ) : (
          <AppText variant="label" color={colors.info}>
            {t('strength.live.noExercise')}
          </AppText>
        )}
      </View>
      <View
        testID="live-hr"
        accessible
        accessibilityLabel={`${t('strength.live.hr')}: ${hrShown === null ? t('strength.live.hrNone') : `${hrShown} bpm`}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="heart" color={colors.negative} size={22} fill={colors.negative} />
        <Num size={36} unit={hrShown === null ? undefined : 'bpm'} unitSize={13} unitColor={colors.textMuted}>
          {hrShown === null ? '–' : `${hrShown}`}
        </Num>
      </View>
    </View>
  );

  const setTable = (group: ExerciseGroup<SessionExercise>): ReactElement | null => {
    const item = firstOf(group);
    const next = nextSetOf(group, session.sets, drafts, phases, labels.units);
    if (item === undefined || next === null) return null;
    const { key, draft, slot, phase, marks, target } = next;
    const name = groupName(group);
    const logged = loggedOf(key);
    const plan = expandPlan(group.items);
    const bad = invalid[key] ?? [];
    const upcoming = plan.slice(logged.length + 1);
    const counted = suggestReps(bandReps, draft.reps);
    const wristQuiet = isWristQuiet(key);
    const markAt = (at: number): { phase: SetPhase; n: number } => marks[at] ?? { phase: 'main', n: at + 1 };
    const steppers = (value: SetDraft, active: boolean, row: number): ReactElement => (
      <View style={{ flexDirection: stackSteppers ? 'column' : 'row', gap: spacing.sm, alignItems: stackSteppers ? 'flex-start' : 'center' }}>
        <NumberStepper
          value={value.reps}
          onChangeText={(reps) => patchDraft(key, draft, { reps })}
          onStep={(direction) => patchDraft(key, draft, { reps: stepDraftValue(draft.reps, direction, STRENGTH_LIMITS.reps, 0) })}
          label={`${t('strength.live.reps')}, ${t('strength.live.setNumber', { n: row })}`}
          lessLabel={t('strength.live.lessReps')}
          moreLabel={t('strength.live.moreReps')}
          error={active && bad.includes('reps')}
          disabled={!active}
          testID={active ? `live-reps-${key}` : `live-plan-reps-${key}-${row}`}
        />
        <NumberStepper
          value={value.weight}
          onChangeText={(weight) => patchDraft(key, draft, { weight })}
          onStep={(direction) => patchDraft(key, draft, { weight: stepDraftValue(draft.weight, direction * weightStep, weightLimits, 2) })}
          label={`${t('strength.live.weight')} (${labels.unit}), ${t('strength.live.setNumber', { n: row })}`}
          lessLabel={t('strength.live.lessWeight')}
          moreLabel={t('strength.live.moreWeight')}
          decimal
          error={active && bad.includes('weight')}
          disabled={!active}
          testID={active ? `live-weight-${key}` : `live-plan-weight-${key}-${row}`}
        />
      </View>
    );
    const activeMark = markAt(logged.length);
    const fewReps = counted !== null && lowConfidenceReps(counted);
    return (
      <Card testID={`live-exercise-${key}`} style={{ gap: spacing.xs }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <AppText variant="label" muted style={{ minWidth: 36 }}>
            {t('strength.live.typeHead')}
          </AppText>
          <AppText variant="label" muted style={{ flex: 1 }} numberOfLines={2}>
            {`${t('strength.live.reps')} · ${labels.unit}`}
          </AppText>
          {logged.length === 0 ? (
            <Pressable
              testID={`live-remove-${key}`}
              accessibilityRole="button"
              accessibilityLabel={t('strength.live.removeExercise', { name })}
              onPress={() => void removeGroup(group)}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="trash" color={colors.textMuted} size={18} />
            </Pressable>
          ) : null}
        </View>
        {logged.map((set, at) => {
          const line = `${t('strength.live.setLine', { n: at + 1, reps: set.reps, weight: labels.weightText(set.weightKg) })}${set.rpe === null ? '' : ` · ${t('strength.live.setRpe', { rpe: labels.num(set.rpe, Number.isInteger(set.rpe) ? 0 : 1) })}`}`;
          const mark = markAt(at);
          const measured = motionText(motion.sets[set.id], motion.highRate, wristQuiet, mark.phase === 'warmup');
          return (
            <View key={set.id} style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
              <View testID={`live-set-${set.id}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 52 }}>
                <SetTypeMark
                  phase={mark.phase}
                  n={mark.n}
                  label={t('strength.phase.changeSet', { phase: t(`strength.phase.long.${mark.phase}`), reps: set.reps, weight: labels.weightText(set.weightKg) })}
                  onPress={() => setTypeTarget({ kind: 'logged', set, n: mark.n, name })}
                  testID={`live-set-phase-${set.id}`}
                />
                <Pressable
                  testID={`live-set-edit-${set.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={line}
                  accessibilityHint={t('strength.set.edit', { n: at + 1 })}
                  onPress={() => setEditing({ set, n: at + 1 })}
                  style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, opacity: 0.7, minHeight: 44 }}>
                  <Num size={20}>{`${set.reps} ×`}</Num>
                  <Num size={20} unit={labels.unit} unitSize={12} unitColor={colors.textMuted}>
                    {labels.weight(set.weightKg)}
                  </Num>
                  {set.rpe === null ? null : <Chip label={t('strength.live.setRpe', { rpe: labels.num(set.rpe, Number.isInteger(set.rpe) ? 0 : 1) })} small />}
                </Pressable>
                {set.source === 'band' ? <BandMark id={set.id} low={motion.sets[set.id]?.confidence === 'low'} /> : null}
                <Pop play={set.source === 'manual' && !seenSets.has(set.id)} onPlayed={() => seenSets.add(set.id)}>
                  <Icon name="checkCircle" color={colors.positive} size={26} strokeWidth={2.2} />
                </Pop>
                <Pressable
                  testID={`live-delete-set-${set.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={t('strength.live.removeSet', { n: at + 1, name })}
                  onPress={() => void removeLogged(key, set.id)}
                  style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="close" color={colors.textMuted} size={16} />
                </Pressable>
              </View>
              {measured === null ? null : (
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingLeft: 44, paddingBottom: spacing.sm }} testID={`live-set-motion-${set.id}`}>
                  <Icon name="pulse" color={colors.accent} size={14} />
                  <AppText variant="caption" muted style={{ flexShrink: 1 }}>
                    {measured}
                  </AppText>
                </View>
              )}
            </View>
          );
        })}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 56, borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing.xs }}>
          <SetTypeMark
            phase={activeMark.phase}
            n={activeMark.n}
            label={t('strength.phase.changeSet', { phase: t(`strength.phase.long.${activeMark.phase}`), reps: draft.reps, weight: `${draft.weight} ${labels.unit}` })}
            onPress={() => setTypeTarget({ kind: 'next', slot, phase: activeMark.phase, n: activeMark.n, name, draft })}
            testID={`live-phase-${key}`}
          />
          <View style={{ flex: 1, gap: spacing.xs }}>{steppers(draft, true, logged.length + 1)}</View>
          <Pressable
            testID={`live-log-${key}`}
            accessibilityRole="button"
            accessibilityLabel={t('strength.live.markDone', { n: logged.length + 1, name })}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() => void log(key, next.exerciseName, next.muscle, draft, next.storedKg, phase)}
            style={({ pressed }) => ({
              width: 44,
              height: 44,
              borderRadius: radius.pill,
              borderWidth: 2,
              borderColor: colors.borderStrong,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: busy ? 0.4 : pressed ? 0.7 : 1,
            })}>
            <Icon name="check" color={colors.textMuted} size={18} />
          </Pressable>
        </View>
        {counted !== null && group === exercise ? (
          <View style={{ gap: 6, paddingLeft: 44, paddingBottom: spacing.sm }}>
            <Pressable
              testID={`live-band-reps-${key}`}
              accessibilityRole="button"
              onPress={() => patchDraft(key, draft, { reps: String(counted) })}
              style={{
                alignSelf: 'flex-start',
                minHeight: 44,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: spacing.md,
                borderRadius: radius.pill,
                borderWidth: 1.5,
                borderStyle: fewReps ? 'dashed' : 'solid',
                borderColor: fewReps ? colors.textMuted : colors.accent,
                backgroundColor: fewReps ? 'transparent' : colors.accentSoft,
              }}>
              <Icon name="pulse" color={fewReps ? colors.textMuted : colors.accent} size={14} />
              <AppText variant="label">{t(fewReps ? 'strength.motion.countedFew' : 'strength.motion.counted', { n: counted })}</AppText>
            </Pressable>
            {fewReps ? (
              <AppText variant="caption" muted testID={`live-band-reps-few-${key}`}>
                {t('strength.motion.countedFewNote', { n: counted })}
              </AppText>
            ) : null}
          </View>
        ) : null}
        {upcoming.map((planSet, at) => {
          const row = logged.length + 2 + at;
          const mark = markAt(logged.length + 1 + at);
          const value: SetDraft = { reps: `${planSet.reps}`, weight: weightInputText(planSet.weightKg, labels.units), rpe: '' };
          return (
            <View key={`plan-${row}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 56, borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing.xs }}>
              <SetTypeMark phase={mark.phase} n={mark.n} label={t(`strength.phase.long.${mark.phase}`)} testID={`live-plan-phase-${key}-${row}`} />
              <View style={{ flex: 1 }}>{steppers(value, false, row)}</View>
              <View style={{ width: 44, height: 44, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.border }} />
            </View>
          );
        })}
        <AppText variant="caption" muted numeric>
          {t('strength.live.progress', { done: logged.length, target })}
        </AppText>
        {wristQuiet ? (
          <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }} testID={`live-wrist-quiet-${key}`}>
            <Icon name="steps" color={colors.textMuted} size={16} />
            <AppText variant="caption" muted style={{ flex: 1 }}>
              {t('strength.live.wristQuiet')}
            </AppText>
          </View>
        ) : null}
        <Field
          label={t('strength.live.rpe')}
          error={bad.includes('rpe')}
          value={draft.rpe}
          onChangeText={(rpe) => patchDraft(key, draft, { rpe })}
          keyboardType="decimal-pad"
          testID={`live-rpe-${key}`}
        />
        <AppText variant="caption" color={bad.length > 0 ? colors.negative : colors.textMuted}>
          {bad.length > 0
            ? t('strength.live.errorSet')
            : `${t('strength.live.limits', {
                repsMin: STRENGTH_LIMITS.reps.min,
                repsMax: STRENGTH_LIMITS.reps.max,
                weightMin: labels.num(weightLimits.min),
                weightMax: labels.num(weightLimits.max),
                unit: labels.unit,
              })} ${t('strength.live.rpeHint')}`}
        </AppText>
      </Card>
    );
  };

  const upNextCard = (group: ExerciseGroup<SessionExercise>): ReactElement => (
    <Card testID="live-up-next" style={{ gap: spacing.sm }}>
      <AppText variant="label" muted>
        {t('strength.live.upNext')}
      </AppText>
      <AppText variant="bodyStrong" testID="live-up-next-name">
        {`${groupName(group)} · ${planSummaryText(t, labels, expandPlan(group.items))}`}
      </AppText>
      {isWristQuiet(group.exerciseKey) ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }} testID="live-up-next-wrist">
          <Icon name="steps" color={colors.textMuted} size={18} />
          <AppText variant="label" color={colors.textSoft} style={{ flex: 1 }}>
            {t('strength.live.wristQuiet')}
          </AppText>
        </View>
      ) : null}
    </Card>
  );

  const lockNext = exercise === undefined ? null : nextSetOf(exercise, session.sets, drafts, phases, labels.units);
  const lockMark = lockNext === null ? undefined : lockNext.marks[lockNext.done];
  const lockContent =
    userData.notifications.strengthLockScreen === false || !lockScreen.available()
      ? null
      : lockScreenContent(
          {
            sessionName: session.name,
            exerciseName: exercise === undefined ? null : groupName(exercise),
            unit: labels.unit,
            next:
              lockNext === null
                ? null
                : {
                    phase: lockMark?.phase ?? lockNext.phase,
                    n: lockMark?.n ?? lockNext.done + 1,
                    done: lockNext.done,
                    target: lockNext.target,
                    valid: lockNext.valid,
                    reps: lockNext.draft.reps,
                    weight: lockNext.draft.weight,
                  },
            rest: timer,
          },
          t,
        );
  const lockHandlers: LockScreenHandlers = {
    setDone: async () => {
      if (lockNext === null || !lockNext.valid) return;
      const slot = `${lockNext.key}:${lockNext.done}`;
      if (lockLogged.current === slot) return;
      if (await log(lockNext.key, lockNext.exerciseName, lockNext.muscle, lockNext.draft, lockNext.storedKg, lockNext.phase)) lockLogged.current = slot;
    },
    skipRest: () => dispatch({ kind: 'skip' }),
    restEnd: () => tick(Date.now()),
  };

  return (
    <StrengthPage
      title={session.name}
      testID="strength-live"
      close
      center={<ElapsedHeader session={session} elapsedLabel={t('strength.live.elapsed')} />}
      hero={hero}>
      <StrengthLockScreenSync content={lockContent} handlers={lockHandlers} />
      {live.active && live.heartRate === null ? (
        <AppText variant="caption" muted testID="live-hr-waiting">
          {t('strength.live.hrWaiting')}
        </AppText>
      ) : null}
      {!live.active && live.waiting === true ? (
        <AppText variant="caption" muted testID="live-hr-returning">
          {t('activity.live.waiting')}
        </AppText>
      ) : null}
      {!live.active && live.waiting !== true ? (
        <View style={{ gap: spacing.sm }}>
          <AppText variant="caption" muted testID="live-hr-off">
            {t('strength.live.hrOff')}
          </AppText>
          <Button
            label={t('strength.live.hrStart')}
            variant="tertiary"
            icon="heart"
            onPress={() => {
              startedLiveHere.current = true;
              void startLive();
            }}
            testID="live-hr-start"
          />
        </View>
      ) : null}

      {exercise === undefined ? (
        <AppText variant="body" muted testID="live-empty">
          {t('strength.live.empty')}
        </AppText>
      ) : (
        <>
          <SetTypeLegend testID="live-legend" />
          {setTable(exercise)}
        </>
      )}

      {motion.highRate ? (
        <Card testID="live-motion" style={{ gap: spacing.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Icon name="pulse" color={colors.accent} size={18} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="bodyStrong">{t('strength.motion.title')}</AppText>
              <AppText variant="label" muted testID="live-motion-state">
                {raw.owners.workout.includes('imu') && raw.imu?.rateHz != null ? t('strength.motion.streaming', { rate: raw.imu.rateHz }) : t('strength.motion.waiting')}
              </AppText>
            </View>
          </View>
          <ToggleRow
            title={t('strength.motion.bandRecording')}
            subtitle={t('strength.motion.bandRecordingBody')}
            value={motion.bandRecording}
            onChange={(on) => void motionActions.setBandRecording(on)}
            testID="live-band-recording"
          />
        </Card>
      ) : null}

      <RestTimerCard
        timer={timer}
        restS={restS}
        setRestS={setRestS}
        buzzOnRest={buzzOnRest}
        setBuzzOnRest={setBuzzOnRest}
        connected={connected}
        dispatch={dispatch}
      />

      <StatGrid testID="live-tiles">
        <LiveLoadTile session={session} heartRate={heartRate} referenceAt={referenceAt} />
        <GridTile label={t('strength.live.volume')} value={volume.value} unit={volume.unit} caption={t('strength.live.volumeNote')} testID="live-volume" />
      </StatGrid>

      {upNext === undefined ? null : upNextCard(upNext)}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
        <Button
          label={t('strength.live.next')}
          variant="soft"
          disabled={index >= exercises.length - 1}
          onPress={() => setCurrent(index + 1)}
          style={{ flexGrow: 1, flexBasis: 140 }}
          testID="live-next"
        />
        <Button label={t('strength.live.finish')} onPress={() => void finish()} disabled={busy || total === 0} style={{ flexGrow: 1, flexBasis: 120 }} testID="live-finish" />
      </View>
      {total === 0 ? (
        <AppText variant="caption" muted testID="live-finish-hint">
          {t('strength.live.finishNeedsSet')}
        </AppText>
      ) : null}

      {exercises.length > 1 ? (
        <Section title={t('strength.live.exercises')}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {exercises.map((group, at) => (
              <Pill
                key={group.exerciseKey}
                label={t('strength.live.jump', { name: groupName(group), done: loggedOf(group.exerciseKey).length, target: expandPlan(group.items).length })}
                selected={at === index}
                onPress={() => setCurrent(at)}
                testID={`live-jump-${group.exerciseKey}`}
              />
            ))}
          </View>
        </Section>
      ) : null}

      <Section title={t('strength.live.addExercise')}>
        {picking ? (
          <ExercisePicker exclude={exercises.map((group) => group.exerciseKey)} onPick={(ref) => void add(ref)} onClose={() => setPicking(false)} />
        ) : (
          <Button label={t('strength.live.addExercise')} variant="secondary" icon="plus" onPress={() => setPicking(true)} testID="live-add" />
        )}
      </Section>

      {confirmDiscard ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' }}>
          <Button label={t('strength.live.confirmDiscard')} variant="danger" onPress={() => void discard()} testID="live-confirm-discard" />
          <Button label={t('strength.live.keepGoing')} variant="tertiary" onPress={() => setConfirmDiscard(false)} testID="live-keep" />
        </View>
      ) : (
        <Button label={t('strength.live.discard')} variant="tertiary" onPress={() => setConfirmDiscard(true)} testID="live-discard" />
      )}
      {editing === null ? null : (
        <SetEditSheet
          set={editing.set}
          n={editing.n}
          exercises={groupExercises(session.exercises).flatMap((group) => {
            const first = group.items[0];
            return first === undefined ? [] : [{ key: group.exerciseKey, name: labels.nameOf(first.exerciseKey, first.exerciseName), muscle: first.muscle, custom: false }];
          })}
          onSave={(patch) => {
            const id = editing.set.id;
            setEditing(null);
            void strengthActions.updateSet(id, patch);
          }}
          onDelete={() => {
            const { exerciseKey, id } = editing.set;
            setEditing(null);
            void removeLogged(exerciseKey, id);
          }}
          onClose={() => setEditing(null)}
        />
      )}
      <SetTypeSheet
        visible={typeTarget !== null}
        context={typeTarget === null ? '' : typeContext(typeTarget)}
        current={typeTarget === null ? 'main' : typeTarget.kind === 'logged' ? phaseOf(typeTarget.set.phase) : typeTarget.phase}
        impact={
          typeTarget?.kind === 'logged'
            ? { set: typeTarget.set, exerciseName: typeTarget.name, volumeText: labels.volumeText, deltaKg: (to) => phaseChangeVolumeKg(typeTarget.set, to) }
            : undefined
        }
        onSave={saveType}
        onClose={() => setTypeTarget(null)}
      />
    </StrengthPage>
  );
}
