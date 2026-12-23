import type { ExposureId } from '@openhoop/analytics';

import { BODY_AGE_RANGE_YEARS, PACE_MIN_DAYS, PHENO_WINDOW_DAYS, type PaceOfAging, type PhenoPoint } from '@/data/bodyAgeDerived';
import { addDays } from '@/data/derived';
import { EXPOSURE_WINDOW_DAYS } from '@/data/effectiveAgeDerived';
import { TRAIL_MIN_WEEKS, TRAIL_MIN_WORN_DAYS, TRAIL_PAUSED_WEEKS, TRAIL_WEEKS, type TrailMover, type TrailView } from '@/data/trailDerived';
import type { Language } from '@/data/types';
import type { TFunction } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';

export interface TrailText {
  t: TFunction;
  language: Language;
}

const DAYS_PER_YEAR = 365.25;
const WINDOW_WEEKS = EXPOSURE_WINDOW_DAYS / 7;

export const TRAIL_RULES = {
  worn: TRAIL_MIN_WORN_DAYS,
  window: EXPOSURE_WINDOW_DAYS,
  windowWeeks: WINDOW_WEEKS,
  min: TRAIL_MIN_WEEKS,
  weeks: TRAIL_WEEKS,
  paused: TRAIL_PAUSED_WEEKS,
} as const;

function rounded(value: number, language: Language): string {
  return formatNumber(Math.abs(value), 1, language);
}

export function isNone(value: number): boolean {
  return Number(Math.abs(value).toFixed(1)) === 0;
}

export function habitName(id: ExposureId, t: TFunction): string {
  return t(`health.bodyAge.trail.habit.${id}`);
}

export function shortYounger(younger: number, { t, language }: TrailText): string {
  if (isNone(younger)) return t('health.bodyAge.trail.short.none');
  return t(younger > 0 ? 'health.bodyAge.trail.short.younger' : 'health.bodyAge.trail.short.older', { years: rounded(younger, language) });
}

export function longYounger(younger: number, { t, language }: TrailText): string {
  if (isNone(younger)) return t('health.bodyAge.trail.long.none');
  return t(younger > 0 ? 'health.bodyAge.trail.long.younger' : 'health.bodyAge.trail.long.older', { years: rounded(younger, language) });
}

export function ageYounger(younger: number, { t, language }: TrailText): string {
  if (isNone(younger)) return t('health.bodyAge.trail.sameAge');
  return t(younger > 0 ? 'health.bodyAge.youngerThanAge' : 'health.bodyAge.olderThanAge', { years: rounded(younger, language) });
}

export function moverChip(mover: TrailMover, text: TrailText): string {
  return isNone(mover.change) ? text.t('health.bodyAge.trail.noChange') : shortYounger(-mover.change, text);
}

export function moverCounted(mover: TrailMover, text: TrailText): string {
  return text.t('health.bodyAge.trail.counted', { then: shortYounger(-mover.from, text), now: shortYounger(-mover.to, text) });
}

export function wasText(then: number, now: number, text: TrailText): string {
  const { t, language } = text;
  if (!isNone(then) && !isNone(now) && then > 0 && now > 0) return t('health.bodyAge.trail.was.younger', { then: rounded(then, language), now: rounded(now, language) });
  if (!isNone(then) && !isNone(now) && then < 0 && now < 0) return t('health.bodyAge.trail.was.older', { then: rounded(then, language), now: rounded(now, language) });
  return t('health.bodyAge.trail.was.mixed', { then: ageYounger(then, text), now: ageYounger(now, text) });
}

export function trailPill(view: TrailView, { t }: TrailText): string {
  switch (view.state) {
    case 'ready':
      return t('health.bodyAge.trail.pill.ready', { direction: t(`health.bodyAge.trail.direction.${view.direction}`), weeks: view.spanWeeks });
    case 'building':
      return t('health.bodyAge.trail.pill.building', { counted: view.counted, total: TRAIL_MIN_WEEKS });
    case 'paused':
      return t('health.bodyAge.trail.pill.paused');
    case 'no-age':
      return t('health.bodyAge.trail.pill.no-age');
  }
}

export interface BloodChange {
  from: PhenoPoint;
  to: PhenoPoint;
  change: number;
  passed: number;
}

function dayNumber(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) / 86_400_000;
}

export function bloodChange(pace: Extract<PaceOfAging, { ok: true }>): BloodChange {
  return { from: pace.from, to: pace.to, change: pace.to.phenoAge - pace.from.phenoAge, passed: (dayNumber(pace.to.day) - dayNumber(pace.from.day)) / DAYS_PER_YEAR };
}

export function bloodRow(pace: PaceOfAging, { t, language }: TrailText): string {
  if (!pace.ok) return t(`health.bodyAge.blood.reason.${pace.reason}`, { days: PACE_MIN_DAYS, draws: pace.draws });
  const change = bloodChange(pace);
  const row = t(`health.bodyAge.blood.row.${bloodWay(change.change)}`, bloodValues(change, language));
  return withinTestSpread(change) ? `${row} ${t('health.bodyAge.blood.row.within', { years: BODY_AGE_RANGE_YEARS.pheno })}` : row;
}

function withinTestSpread(change: BloodChange): boolean {
  return Math.abs(change.change - change.passed) < BODY_AGE_RANGE_YEARS.pheno;
}

type BloodWay = 'rose' | 'fell' | 'same';

function bloodWay(change: number): BloodWay {
  if (isNone(change)) return 'same';
  return change < 0 ? 'fell' : 'rose';
}

function bloodValues(change: BloodChange, language: Language): Record<'change' | 'passed' | 'from' | 'to', string> {
  return { change: rounded(change.change, language), passed: formatNumber(change.passed, 1, language), from: change.from.day, to: change.to.day };
}

export function bloodResult(change: BloodChange, { t, language }: TrailText): string {
  const way = bloodWay(change.change);
  const said = t(`health.bodyAge.blood.text.${way}`, bloodValues(change, language));
  if (withinTestSpread(change)) return `${said} ${t('health.bodyAge.blood.compare.within', { years: BODY_AGE_RANGE_YEARS.pheno })}`;
  if (way === 'fell') return `${said} ${t('health.bodyAge.blood.compare.fell')}`;
  return `${said} ${t(change.change < change.passed ? 'health.bodyAge.blood.compare.slower' : 'health.bodyAge.blood.compare.faster')}`;
}

export type CheckState = 'done' | 'missing';

export interface BloodCheck {
  key: 'birth' | 'first' | 'second';
  title: string;
  note: string;
  state: CheckState;
}

export function bloodChecks(pace: PaceOfAging, history: readonly PhenoPoint[], { t }: TrailText): BloodCheck[] {
  const noBirth = !pace.ok && pace.reason === 'needs-birth-date';
  const first = noBirth ? undefined : history[0];
  const newest = history[history.length - 1];
  const from = first === undefined ? null : addDays(first.day, PACE_MIN_DAYS);
  const firstNote =
    first !== undefined
      ? t('health.bodyAge.blood.check.firstDone', { window: PHENO_WINDOW_DAYS, day: first.day })
      : t(noBirth ? 'health.bodyAge.blood.check.firstWaiting' : 'health.bodyAge.blood.check.firstMissing', { window: PHENO_WINDOW_DAYS });
  const early = !pace.ok && pace.reason === 'too-close' ? newest : undefined;
  const secondNote =
    from === null
      ? t('health.bodyAge.blood.check.secondNone', { days: PACE_MIN_DAYS })
      : early !== undefined
        ? t('health.bodyAge.blood.check.secondEarly', { days: PACE_MIN_DAYS, day: from, newest: early.day })
        : t('health.bodyAge.blood.check.secondFrom', { days: PACE_MIN_DAYS, day: from });
  return [
    { key: 'birth', title: t('health.bodyAge.blood.check.birth'), note: t('health.bodyAge.blood.check.birthNote'), state: noBirth ? 'missing' : 'done' },
    { key: 'first', title: t('health.bodyAge.blood.check.first'), note: firstNote, state: first === undefined ? 'missing' : 'done' },
    { key: 'second', title: t('health.bodyAge.blood.check.second'), note: secondNote, state: pace.ok ? 'done' : 'missing' },
  ];
}
