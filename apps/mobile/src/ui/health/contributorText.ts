import type { Contributor, ContributorId, ScaleZone } from '@/data/contributors';
import { termName, type TermId } from '@/data/terms';
import type { Language, Units } from '@/data/types';
import type { TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { formatWeight } from '@/lib/units';
import type { ChipTone } from '@/ui/Chip';

const CONTRIBUTOR_NAME: Readonly<Record<ContributorId, { term: TermId } | { key: TranslationKey }>> = {
  sleepConsistency: { key: 'health.contrib.sleepConsistency' },
  sleepHours: { term: 'asleep' },
  moderateVigorous: { key: 'health.contrib.moderateVigorous' },
  zones45: { key: 'health.contrib.zones45' },
  strength: { key: 'health.contrib.strength' },
  steps: { term: 'steps' },
  vo2max: { term: 'vo2max' },
  restingHr: { term: 'restingHr' },
  leanMass: { key: 'health.contrib.leanMass' },
};

export function contributorName(id: ContributorId, t: TFunction): string {
  const name = CONTRIBUTOR_NAME[id];
  return 'term' in name ? termName(name.term, t) : t(name.key);
}

export interface ContributorText {
  t: TFunction;
  language: Language;
  units: Units;
}

function hoursMinutes(seconds: number): string {
  const total = Math.round(seconds / 60);
  return `${Math.floor(total / 60)}:${`${total % 60}`.padStart(2, '0')}`;
}

function weekMinutes(minutes: number, { t, language }: ContributorText): string {
  if (minutes >= 60) return t('health.contrib.fmt.perWeek', { value: hoursMinutes(minutes * 60) });
  return t('health.contrib.fmt.minPerWeek', { value: formatNumber(minutes, 0, language) });
}

export function formatContributor(id: ContributorId, value: number, text: ContributorText): string {
  const { t, language, units } = text;
  switch (id) {
    case 'sleepConsistency':
      return `${formatNumber(value, 0, language)}%`;
    case 'sleepHours':
      return hoursMinutes(value);
    case 'moderateVigorous':
    case 'zones45':
      return weekMinutes(value, text);
    case 'strength':
      return t('health.contrib.fmt.daysPerWeek', { value: formatNumber(value, 1, language) });
    case 'steps':
      return t('health.contrib.fmt.perDay', { value: formatNumber(Math.round(value / 10) * 10, 0, language) });
    case 'vo2max':
      return formatNumber(value, 0, language);
    case 'restingHr':
      return `${formatNumber(value, 0, language)} ${t('unit.bpm')}`;
    case 'leanMass': {
      const weight = formatWeight(value, units, language);
      return `${weight.value} ${weight.unit}`;
    }
  }
}

export function contributorValue(c: Contributor, text: ContributorText): string | null {
  return c.value === null ? null : formatContributor(c.id, c.value, text);
}

export function contributorTarget(c: Contributor, text: ContributorText): string | null {
  const { t, language } = text;
  const { target } = c;
  if (target.kind === 'none') return null;
  if (c.id === 'sleepHours') return t('health.contrib.fmt.hours', { low: formatNumber(target.low / 3600, 0, language), high: formatNumber((target.high ?? target.low) / 3600, 0, language) });
  if (c.id === 'strength') return t('health.contrib.fmt.atLeastDays', { value: formatNumber(target.low, 0, language) });
  if (c.id === 'moderateVigorous') return t('health.contrib.fmt.minRange', { low: formatNumber(target.low, 0, language), high: formatNumber(target.high ?? target.low, 0, language) });
  if (c.id === 'steps') return t('health.contrib.fmt.perDay', { value: `${formatNumber(target.low, 0, language)}–${formatNumber(target.high ?? target.low, 0, language)}` });
  const low = formatNumber(target.low, 0, language);
  const high = target.high === null ? null : formatNumber(target.high, 0, language);
  const range = high === null ? `${low}+` : `${low}–${high}`;
  return c.id === 'restingHr' ? `${range} ${t('unit.bpm')}` : range;
}

export function targetBasis(c: Contributor, t: TFunction): string {
  if (c.target.kind === 'range') return t(`health.contrib.basis.${c.target.basis}`);
  return t(`health.contrib.target.${c.targetReason ?? 'none-published'}`);
}

export function contributorCount(c: Contributor, { t, language }: { t: TFunction; language: Language }): string {
  const { count } = c;
  if (count.kind === 'missing') return t(`health.contrib.count.${count.reason}`);
  if (count.kind === 'excluded') return t(`health.contrib.notCounted.${count.reason}`);
  const years = formatNumber(Math.abs(count.years), 1, language);
  const worth = Number(years.replace(',', '.')) === 0 ? t('health.contrib.count.same') : t(count.years > 0 ? 'health.contrib.count.older' : 'health.contrib.count.younger', { years });
  if (count.input === null) return worth;
  const value = formatNumber(count.input, 0, language);
  const from = c.id === 'sleepConsistency' ? t('health.contrib.counted.sri', { value }) : c.id === 'restingHr' ? t('health.contrib.counted.awakeHr', { value }) : t('health.contrib.counted.weighted', { value });
  return `${from} · ${worth}`;
}

export function contributorReason(c: Contributor, t: TFunction): string {
  return c.reason === null ? t('why.noNumber') : t(`health.contrib.reason.${c.reason}`);
}

export function contributorTone(c: Contributor): ChipTone {
  if (c.status === null) return 'neutral';
  if (c.id === 'restingHr') return c.status === 'above' ? 'warning' : 'positive';
  if (c.status === 'below') return 'warning';
  if (c.status === 'above' && c.id === 'sleepHours') return 'warning';
  return 'positive';
}

export function zoneTone(c: Contributor, zone: ScaleZone): ChipTone {
  if (c.id === 'restingHr') return zone === 'above' ? 'warning' : zone === 'below' ? 'info' : 'positive';
  if (zone === 'below') return 'negative';
  if (zone === 'target') return 'positive';
  return c.id === 'sleepHours' ? 'warning' : 'neutral';
}

export function contributorStatus(c: Contributor, t: TFunction): string | null {
  if (c.value === null) return null;
  if (c.status === null) return t('health.contrib.status.none');
  if (c.target.kind === 'range' && c.target.basis === 'own') return t(`health.contrib.statusOwn.${c.status}`);
  return t(`health.contrib.status.${c.status}`);
}

export function contributorSource(id: ContributorId, customZones: boolean): TranslationKey {
  if (customZones && id === 'moderateVigorous') return 'health.contrib.moderateVigorous.sourceCustom';
  if (customZones && id === 'zones45') return 'health.contrib.zones45.sourceCustom';
  return `health.contrib.${id}.source`;
}
