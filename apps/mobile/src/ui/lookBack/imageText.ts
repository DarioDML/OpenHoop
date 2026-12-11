import type { ShareFact } from '@/data/lookBack/types';
import type { Language } from '@/data/types';
import { countKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { formatSigned } from '@/lib/format';

import { grouped, hoursMinutes } from './storyText';

export interface FactText {
  number: string;
  unit: string | null;
  caption: string;
  label: string;
}

export function factText(fact: ShareFact, t: TFunction, language: Language, band: boolean): FactText {
  switch (fact.kind) {
    case 'trainingTime': {
      const hours = Math.floor(fact.seconds / 3_600);
      return {
        number: grouped(hours, language),
        unit: null,
        caption: t(countKey(hours, 'lookBack.image.caption.trainingTimeOne', 'lookBack.image.caption.trainingTime')),
        label: t(countKey(hours, 'lookBack.image.switch.trainingTimeOne', 'lookBack.image.switch.trainingTime'), { hours: grouped(hours, language) }),
      };
    }
    case 'strengthSets':
      return {
        number: grouped(fact.sets, language),
        unit: null,
        caption: t(countKey(fact.sets, 'lookBack.image.caption.strengthSetsOne', 'lookBack.image.caption.strengthSets')),
        label: t(countKey(fact.sets, 'lookBack.image.switch.strengthSetsOne', 'lookBack.image.switch.strengthSets'), { sets: grouped(fact.sets, language) }),
      };
    case 'longestRun':
      return {
        number: String(fact.days),
        unit: null,
        caption: t(band ? 'lookBack.image.caption.longestRunBand' : 'lookBack.image.caption.longestRunMeasured'),
        label: t('lookBack.image.switch.longestRun', { days: fact.days }),
      };
    case 'sleepPerNight': {
      const value = hoursMinutes(t, fact.seconds);
      return { number: value, unit: null, caption: t('lookBack.image.caption.sleepPerNight'), label: t('lookBack.image.switch.sleepPerNight', { value }) };
    }
    case 'hrvChange': {
      const value = formatSigned(Math.round(fact.deltaMs), 0, language);
      return { number: value, unit: t('unit.ms'), caption: t('lookBack.image.caption.hrvChange'), label: t('lookBack.image.switch.hrvChange', { value }) };
    }
  }
}

