import { copyText } from '@/i18n/copy';
import type { TFunction } from '@/i18n/useT';

import { stepsFor, whyMissing, type GuideContext, type GuideId, type GuideSignal, type GuideStep } from './guides';

export interface GuideRun {
  guide: GuideId;
  steps: readonly GuideStep[];
  index: number;
  /** Until the first screen is there, the pages passed on the way do not count as leaving. */
  opening: boolean;
}

export type GuideState = { kind: 'idle' } | { kind: 'running'; run: GuideRun } | { kind: 'ended'; guide: GuideId; how: 'done' | 'left' | 'exit' };

export type GuideEvent = { type: 'start'; guide: GuideId; context: GuideContext } | { type: 'path'; path: string } | { type: 'signal'; signal: GuideSignal } | { type: 'exit' };

export const GUIDE_IDLE: GuideState = { kind: 'idle' };

/** Pages that lie over a guide's screen and come back to it by themselves. */
const SIDE_PATHS: ReadonlySet<string> = new Set(['/home/date-picker']);

export function normalPath(path: string): string {
  const plain = (path.split(/[?#]/)[0] ?? '').replace(/\/\([^)]+\)/g, '').replace(/\/+$/, '');
  return plain === '' ? '/' : plain;
}

function at(run: GuideRun, index: number): GuideState {
  return index >= run.steps.length ? { kind: 'ended', guide: run.guide, how: 'done' } : { kind: 'running', run: { ...run, index, opening: false } };
}

function onPath(state: GuideState, run: GuideRun, rawPath: string): GuideState {
  const path = normalPath(rawPath);
  const current = run.steps[run.index];
  if (current === undefined) return state;
  if (path === current.path) return run.opening ? at(run, run.index) : state;
  if (run.opening || SIDE_PATHS.has(path)) return state;
  const later = run.steps.findIndex((step, i) => i > run.index && step.path === path);
  if (later !== -1) return at(run, later);
  for (let i = run.index - 1; i >= 0; i--) if (run.steps[i]?.path === path) return at(run, i);
  return { kind: 'ended', guide: run.guide, how: 'left' };
}

function onSignal(state: GuideState, run: GuideRun, signal: GuideSignal): GuideState {
  if (run.opening) return state;
  const finished = run.steps.findIndex((step, i) => i >= run.index && step.done === signal);
  return finished === -1 ? state : at(run, finished + 1);
}

export function guideReducer(state: GuideState, event: GuideEvent): GuideState {
  if (event.type === 'start') {
    const steps = stepsFor(event.guide, event.context);
    return steps.length === 0 ? GUIDE_IDLE : { kind: 'running', run: { guide: event.guide, steps, index: 0, opening: true } };
  }
  if (state.kind !== 'running') return state;
  const { run } = state;
  switch (event.type) {
    case 'path':
      return onPath(state, run, event.path);
    case 'signal':
      return onSignal(state, run, event.signal);
    case 'exit':
      return { kind: 'ended', guide: run.guide, how: 'exit' };
  }
}

export interface GuideStepView {
  target: GuideStep['target'];
  count: string;
  text: string;
  /** Read out when the step appears. */
  announcement: string;
  /** Shown behind "Don't see it?". */
  missing: string;
}

export function guideStepView(run: GuideRun, context: GuideContext, t: TFunction): GuideStepView | null {
  const step = run.steps[run.index];
  if (step === undefined || run.opening) return null;
  const count = t('guide.count', { step: run.index + 1, steps: run.steps.length });
  const text = copyText(step.text, t);
  return { target: step.target, count, text, announcement: `${count}. ${text}`, missing: copyText(whyMissing(step.target, context), t) };
}
