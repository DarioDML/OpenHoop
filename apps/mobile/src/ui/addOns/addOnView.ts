import { ADD_ONS, type AddOn, type AddOnState } from '@/data/addOns';
import type { UserData } from '@/data/userData';
import type { TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import type { IconName } from '@/ui/Icon';

import type { AddOnItem } from './useAddOns';

export type AddOnGroup = 'todo' | 'installed' | 'available';

/** An add-on that is switched off asks nothing, so it does not count as something to do. */
export function groupOf(state: AddOnState, on: boolean): AddOnGroup {
  if (state === 'missing') return 'available';
  if (state === 'ready' || (state === 'no-access' && !on)) return 'installed';
  return 'todo';
}

export interface StatusView {
  text: TranslationKey;
  icon: IconName | null;
  tone: 'muted' | 'accent' | 'positive' | 'warning' | 'negative';
}

export function statusOf({ state, on, step }: Pick<AddOnItem, 'state' | 'on' | 'step'>): StatusView {
  if (step.kind === 'busy') return { text: 'addOns.status.busy', icon: 'download', tone: 'accent' };
  if (state === 'missing') return { text: 'addOns.status.missing', icon: null, tone: 'muted' };
  if (state === 'other-key') return { text: 'addOns.status.other', icon: 'alert', tone: 'negative' };
  if (state === 'outdated') return { text: 'addOns.status.update', icon: 'alert', tone: 'warning' };
  if (!on) return { text: 'addOns.status.off', icon: null, tone: 'muted' };
  if (state === 'no-access') return { text: 'addOns.status.step', icon: 'alert', tone: 'warning' };
  return { text: 'addOns.status.on', icon: 'checkCircle', tone: 'positive' };
}

export interface MenuLine {
  text: string;
  urgent: boolean;
}

export function menuLine(states: readonly AddOnState[], data: UserData, t: TFunction, addOns: readonly AddOn[] = ADD_ONS): MenuLine {
  const having = (wanted: AddOnState): AddOn[] => addOns.filter((addOn, index) => states[index] === wanted);
  const outdated = having('outdated');
  const [stale] = outdated;
  if (stale !== undefined) return { text: outdated.length === 1 ? t('addOns.menu.updateOne', { name: stale.name }) : t('addOns.menu.updates', { count: outdated.length }), urgent: true };
  const [other] = having('other-key');
  if (other !== undefined) return { text: t('addOns.menu.other', { name: other.name }), urgent: true };
  const step = having('no-access').find((addOn) => addOn.isOn(data));
  if (step !== undefined) return { text: t('addOns.menu.step', { name: step.name }), urgent: true };
  const missing = having('missing').length;
  if (missing === 0) return { text: t('addOns.menu.allInstalled'), urgent: false };
  return { text: missing === 1 ? t('addOns.menu.canInstallOne') : t('addOns.menu.canInstall', { count: missing }), urgent: false };
}
