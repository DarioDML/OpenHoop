import { copyText, joinCopies } from '@/i18n/copy';
import type { TFunction } from '@/i18n/useT';

import { GUIDES, stepsFor, whyMissing, type GuideContext, type GuideId, type GuideSignal, type GuideStep } from './guides';

/** A guide whose first screen has not opened by then ends by itself, so it cannot turn up later. */
export const GUIDE_OPEN_LIMIT_MS = 4_000;

interface Opening {
  from: string;
  until: number;
}

export interface GuideRun {
  guide: GuideId;
  steps: readonly GuideStep[];
  index: number;
  /** Set until the first screen is there. */
  opening: Opening | null;
}

export type GuideEnding = 'done' | 'left' | 'exit' | 'notOpened';

export type GuideState = { kind: 'idle' } | { kind: 'running'; run: GuideRun } | { kind: 'ended'; guide: GuideId; how: GuideEnding };

export type GuideEvent =
  | { type: 'start'; guide: GuideId; context: GuideContext; path: string; atMs: number }
  | { type: 'path'; path: string }
  | { type: 'time'; atMs: number }
  | { type: 'signal'; signal: GuideSignal }
  | { type: 'exit' };

export const GUIDE_IDLE: GuideState = { kind: 'idle' };

/** Pages that lie over a guide's screen and come back to it by themselves. */
const SIDE_PATHS: ReadonlySet<string> = new Set(['/home/date-picker']);

export function normalPath(path: string): string {
  const plain = (path.split(/[?#]/)[0] ?? '').replace(/\/\([^)]+\)/g, '').replace(/\/+$/, '');
  return plain === '' ? '/' : plain;
}

function ended({ guide }: GuideRun, how: GuideEnding): GuideState {
  return { kind: 'ended', guide, how };
}

function at(run: GuideRun, index: number): GuideState {
  return index >= run.steps.length ? ended(run, 'done') : { kind: 'running', run: { ...run, index, opening: null } };
}

function onStart({ guide, context, path, atMs }: Extract<GuideEvent, { type: 'start' }>): GuideState {
  const steps = stepsFor(guide, context);
  const first = steps[0];
  if (first === undefined) return GUIDE_IDLE;
  const from = normalPath(path);
  const opening = from === first.path ? null : { from, until: atMs + GUIDE_OPEN_LIMIT_MS };
  return { kind: 'running', run: { guide, steps, index: 0, opening } };
}

function whileOpening(state: GuideState, run: GuideRun, opening: Opening, path: string): GuideState {
  if (path === run.steps[0]?.path) return at(run, 0);
  return path === opening.from ? state : ended(run, 'notOpened');
}

function onPath(state: GuideState, run: GuideRun, rawPath: string): GuideState {
  const path = normalPath(rawPath);
  if (run.opening !== null) return whileOpening(state, run, run.opening, path);
  const current = run.steps[run.index];
  if (current === undefined || path === current.path || SIDE_PATHS.has(path)) return state;
  const { finish } = GUIDES[run.guide];
  if (finish !== undefined && finish.from === current.path && finish.to === path) return ended(run, 'done');
  const later = run.steps.findIndex((step, i) => i > run.index && step.path === path);
  if (later !== -1) return at(run, later);
  for (let i = run.index - 1; i >= 0; i--) if (run.steps[i]?.path === path) return at(run, i);
  return ended(run, 'left');
}

function onSignal(state: GuideState, run: GuideRun, signal: GuideSignal): GuideState {
  if (run.opening !== null) return state;
  if (GUIDES[run.guide].again === signal) return at(run, 0);
  const finished = run.steps.findIndex((step, i) => i >= run.index && step.done === signal);
  return finished === -1 ? state : at(run, finished + 1);
}

export function guideReducer(state: GuideState, event: GuideEvent): GuideState {
  if (event.type === 'start') return onStart(event);
  if (state.kind !== 'running') return state;
  const { run } = state;
  switch (event.type) {
    case 'path':
      return onPath(state, run, event.path);
    case 'time':
      return run.opening !== null && event.atMs >= run.opening.until ? ended(run, 'notOpened') : state;
    case 'signal':
      return onSignal(state, run, event.signal);
    case 'exit':
      return ended(run, 'exit');
  }
}

/** When a `time` event is due; null when nothing has to be waited for. */
export function guideDeadline(state: GuideState): number | null {
  return state.kind === 'running' ? (state.run.opening?.until ?? null) : null;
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
  if (step === undefined || run.opening !== null) return null;
  const count = t('guide.count', { step: run.index + 1, steps: run.steps.length });
  const text = copyText(step.text, t);
  return { target: step.target, count, text, announcement: `${count}. ${text}`, missing: joinCopies(whyMissing(step.target, context), t) };
}
