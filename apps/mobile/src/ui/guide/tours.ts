import type { Href } from 'expo-router';

import type { TranslationKey } from '@/i18n';
import { copyText, type Copy } from '@/i18n/copy';
import type { TFunction } from '@/i18n/useT';

import { normalPath } from './machine';

/** "Show me around": the app points at one thing after another and says what it is; the user steps with Back and Next. */
export const TOUR_IDS = ['today', 'night', 'training', 'band'] as const;
export type TourId = (typeof TOUR_IDS)[number];

export const TOUR_TARGETS = [
  'today.sleep',
  'today.readiness',
  'today.load',
  'today.vitals',
  'today.plus',
  'night.score',
  'night.asleep',
  'night.stages',
  'night.need',
  'night.edit',
  'night.tonight',
  'training.load',
  'training.target',
  'training.activities',
  'training.steps',
  'training.zones',
  'band.status',
  'band.sync',
  'band.diagnostics',
] as const;
export type TourTargetId = (typeof TOUR_TARGETS)[number];

export interface TourStop {
  target: TourTargetId;
  title: Copy;
  text: Copy;
}

interface TourSpec {
  title: TranslationKey;
  path: '/' | '/sleep' | '/training' | '/band';
  open: Href;
  stops: readonly TourStop[];
}

const stop = (target: TourTargetId, title: TranslationKey, text: TranslationKey): TourStop => ({ target, title: { key: title }, text: { key: text } });

export const TOURS: Readonly<Record<TourId, TourSpec>> = {
  today: {
    title: 'tour.today',
    path: '/',
    open: '/',
    stops: [
      stop('today.sleep', 'metric.sleepScore', 'term.sleepScore.line'),
      stop('today.readiness', 'score.readiness', 'tour.today.readiness'),
      stop('today.load', 'score.load', 'term.load.line'),
      stop('today.vitals', 'home.vitals', 'tour.today.vitals'),
      stop('today.plus', 'tour.today.plusTitle', 'tour.today.plus'),
    ],
  },
  night: {
    title: 'tour.night',
    path: '/sleep',
    open: { pathname: '/sleep', params: { range: 'day' } },
    stops: [
      stop('night.score', 'metric.sleepScore', 'term.sleepScore.line'),
      stop('night.asleep', 'metric.asleep', 'term.asleep.line'),
      stop('night.stages', 'term.stages.name', 'term.stages.line'),
      stop('night.need', 'metric.need', 'term.sleepNeed.line'),
      stop('night.edit', 'lastNight.edit', 'tour.night.edit'),
      stop('night.tonight', 'tonight.title', 'tour.night.tonight'),
    ],
  },
  training: {
    title: 'tour.training',
    path: '/training',
    open: { pathname: '/training', params: { range: 'day' } },
    stops: [
      stop('training.load', 'score.load', 'term.load.line'),
      stop('training.target', 'term.loadTarget.name', 'term.loadTarget.line'),
      stop('training.activities', 'loadScreen.activities', 'tour.training.activities'),
      stop('training.steps', 'metric.steps', 'term.steps.line'),
      stop('training.zones', 'term.zones.name', 'term.zones.line'),
    ],
  },
  band: {
    title: 'tour.band',
    path: '/band',
    open: '/band',
    stops: [
      stop('band.status', 'bandPage.statusSection', 'tour.band.status'),
      stop('band.sync', 'band.sync', 'tour.band.sync'),
      stop('band.diagnostics', 'youBand.diagRow.title', 'tour.band.diagnostics'),
    ],
  },
};

export type TourState = { kind: 'idle' } | { kind: 'touring'; tour: TourId; index: number } | { kind: 'ended'; tour: TourId; how: 'done' | 'stopped' | 'left' };

export type TourEvent = { type: 'start'; tour: TourId } | { type: 'next' } | { type: 'back' } | { type: 'stop' } | { type: 'path'; path: string };

export const TOUR_IDLE: TourState = { kind: 'idle' };

/** A tour stays on its own screen: Back on the first stop does nothing, Next on the last ends it, and any other screen ends it quietly. */
export function tourReducer(state: TourState, event: TourEvent): TourState {
  if (event.type === 'start') return { kind: 'touring', tour: event.tour, index: 0 };
  if (state.kind !== 'touring') return state;
  const { tour, index } = state;
  switch (event.type) {
    case 'next':
      return index + 1 >= TOURS[tour].stops.length ? { kind: 'ended', tour, how: 'done' } : { ...state, index: index + 1 };
    case 'back':
      return index === 0 ? state : { ...state, index: index - 1 };
    case 'stop':
      return { kind: 'ended', tour, how: 'stopped' };
    case 'path':
      return normalPath(event.path) === TOURS[tour].path ? state : { kind: 'ended', tour, how: 'left' };
  }
}

export interface TourStopView {
  target: TourTargetId;
  title: string;
  text: string;
  /** Shown on the first stop of a screen with numbers. */
  hint: string | null;
  count: string;
  stops: number;
  index: number;
  canGoBack: boolean;
  next: string;
  back: string;
  stop: string;
  announcement: string;
}

export function tourStopView(state: TourState, t: TFunction): TourStopView | null {
  if (state.kind !== 'touring') return null;
  const { stops } = TOURS[state.tour];
  const current = stops[state.index];
  if (current === undefined) return null;
  const count = t('tour.count', { stop: state.index + 1, stops: stops.length });
  const title = copyText(current.title, t);
  const text = copyText(current.text, t);
  const last = state.index === stops.length - 1;
  return {
    target: current.target,
    title,
    text,
    hint: state.tour !== 'band' && state.index === 0 ? t('tour.hint') : null,
    count,
    stops: stops.length,
    index: state.index,
    canGoBack: state.index > 0,
    next: t(last ? 'tour.done' : 'tour.next'),
    back: t('tour.back'),
    stop: t('tour.stop'),
    announcement: `${title}, ${count}. ${text}`,
  };
}

export interface TourListItem {
  id: TourId;
  title: string;
  stops: string;
  open: Href;
}

export function tourList(t: TFunction): readonly TourListItem[] {
  return TOUR_IDS.map((id) => ({ id, title: t(TOURS[id].title), stops: t('tour.stops', { count: TOURS[id].stops.length }), open: TOURS[id].open }));
}
