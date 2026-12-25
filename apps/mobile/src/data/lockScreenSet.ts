import type { SetPhase } from '@openhoop/core';
import { keysOf } from '@openhoop/protocol/guards';

import type { TFunction } from '@/i18n/useT';

import type { RestTimer } from './restTimer';

export interface LockScreenContent {
  sessionName: string;
  title: string;
  line: string;
  restState: RestTimer['status'];
  restEndsAtMs: number;
  restOverLabel: string;
  setDoneLabel: string | null;
  skipRestLabel: string | null;
  channelName: string;
  /** Start of a count-up clock in the notification; 0 shows none. */
  elapsedFromMs: number;
}

export interface LockScreenNext {
  phase: SetPhase;
  n: number;
  done: number;
  target: number;
  valid: boolean;
  reps: string;
  weight: string;
}

export interface LockScreenState {
  sessionName: string;
  exerciseName: string | null;
  unit: string;
  next: LockScreenNext | null;
  rest: RestTimer;
}

function nextLine(t: TFunction, next: LockScreenNext, unit: string): string {
  if (!next.valid) return t('strength.lock.checkSet');
  return t('strength.lock.next', {
    set: t(`strength.phase.numbered.${next.phase}`, { n: next.n }),
    reps: next.reps,
    weight: next.weight,
    unit,
    done: next.done,
    target: next.target,
  });
}

export function lockScreenContent(state: LockScreenState, t: TFunction): LockScreenContent {
  const { next, rest } = state;
  return {
    sessionName: state.sessionName,
    title: state.exerciseName ?? t('strength.live.noExercise'),
    line: next === null ? '' : nextLine(t, next, state.unit),
    restState: rest.status,
    restEndsAtMs: rest.status === 'running' ? rest.endsAtMs : 0,
    restOverLabel: t('strength.lock.restOver'),
    setDoneLabel: next !== null && next.valid ? t('strength.lock.setDone') : null,
    skipRestLabel: rest.status === 'running' ? t('strength.live.restSkip') : null,
    channelName: t('strength.lock.channel'),
    elapsedFromMs: 0,
  };
}

export function sameLockScreenContent(a: LockScreenContent | null, b: LockScreenContent | null): boolean {
  if (a === null || b === null) return a === b;
  return keysOf(a).every((key) => a[key] === b[key]);
}
