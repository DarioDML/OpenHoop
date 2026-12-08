import type { WidgetFile, WidgetLine, WidgetSingle, WidgetTone, WidgetView } from '@/lib/widgetSnapshot';
import { darkColors, lightColors, type ColorTokens } from '@/ui/theme';

import { currentView } from './currentView';

const HOUR_S = 3_600;
const LATER_HOURS = [30, 36, 42, 48, 60, 72] as const;
const HOURLY = 24;
const MIDNIGHTS = 3;

export type IosWidgetPalette = Record<'background' | 'tile' | 'track' | 'soft' | WidgetTone, string>;

export interface IosWidgetValues {
  scores: WidgetLine[];
  vitals: WidgetLine[];
  battery: WidgetSingle;
  stress: WidgetSingle;
  steps: WidgetSingle;
  age: string;
  stale: boolean;
  headline: string;
  loadLine: string;
}

export type IosWidgetEntry = { at: number; message: { title: string; body: string } } | { at: number; values: IosWidgetValues };

export interface IosWidgetPayload {
  v: 1;
  light: IosWidgetPalette;
  dark: IosWidgetPalette;
  entries: IosWidgetEntry[];
}

function palette(colors: ColorTokens): IosWidgetPalette {
  return {
    background: colors.surface,
    tile: colors.surfaceAlt,
    track: colors.ringTrack,
    text: colors.text,
    muted: colors.textMuted,
    soft: colors.textSoft,
    warning: colors.warning,
    positive: colors.positive,
    negative: colors.negative,
    sleep: colors.metric.sleep,
    load: colors.metric.load,
    readinessHigh: colors.metric.readinessHigh,
    readinessMid: colors.metric.readinessMid,
    readinessLow: colors.metric.readinessLow,
  };
}

function entryOf(at: number, view: WidgetView): IosWidgetEntry {
  if (view.kind === 'message') return { at, message: { title: view.title, body: view.body } };
  const { scores, vitals, battery, stress, steps, age, stale, headline, loadLine } = view;
  return { at, values: { scores: [...scores], vitals: [...vitals], battery, stress, steps, age, stale, headline, loadLine } };
}

function localMidnight(now: Date, daysAhead: number): number {
  return Math.floor(new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead).getTime() / 1000);
}

/** The moments at which a placed widget must change by itself: the age each hour, and the day at midnight. */
export function timelineTimes(now: Date): number[] {
  const nowS = Math.floor(now.getTime() / 1000);
  const hours = [...Array.from({ length: HOURLY }, (_, i) => i + 1), ...LATER_HOURS].map((hour) => nowS + hour * HOUR_S);
  const midnights = Array.from({ length: MIDNIGHTS }, (_, i) => localMidnight(now, i + 1));
  return [...new Set([nowS, ...hours, ...midnights])].sort((a, b) => a - b);
}

export function iosWidgetPayload(file: WidgetFile | null, now: Date = new Date()): IosWidgetPayload {
  const times = file?.kind === 'values' ? timelineTimes(now) : [Math.floor(now.getTime() / 1000)];
  return {
    v: 1,
    light: palette(lightColors),
    dark: palette(darkColors),
    entries: times.map((at) => entryOf(at, currentView(file, new Date(at * 1000)))),
  };
}
