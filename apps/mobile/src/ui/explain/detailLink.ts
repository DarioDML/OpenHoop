import type { Href } from 'expo-router';

import type { DetailContent, DetailPart, WeekPage } from '@/data/detailSheet';
import { termName, type TermId } from '@/data/terms';
import type { TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { stageLabel } from '@/ui/sleep/stageLabel';

import type { ExplainTarget } from './ExplainProvider';

const WEEK_PAGE_KEYS: Readonly<Record<WeekPage, TranslationKey>> = { sleep: 'tabs.sleep', training: 'tabs.training', readiness: 'score.readiness' };
const HR_STAT_KEYS = { min: 'loadx.hr.min', avg: 'loadx.hr.avg', max: 'loadx.hr.max' } as const;

export function partName(t: TFunction, term: TermId, part: DetailPart | undefined): string {
  if (part?.kind === 'stage') return t(stageLabel(part.stage));
  if (part?.kind === 'zone') return t('detail.zone', { zone: part.zone + 1 });
  if (part?.kind === 'heartRate') return `${termName(term, t)} · ${t(HR_STAT_KEYS[part.stat])}`;
  return termName(term, t);
}

export function detailHref(target: ExplainTarget, content: DetailContent): Href | null {
  return target.href === undefined ? content.href : target.href;
}

export function detailLinkLabel(t: TFunction, target: ExplainTarget, content: DetailContent, name: string): string {
  return target.href === undefined && content.weekOf !== null ? t('detail.openWeek', { page: t(WEEK_PAGE_KEYS[content.weekOf]) }) : t('detail.open', { name });
}
