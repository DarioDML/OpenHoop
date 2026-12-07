import { buildWidgetFile, type WidgetFile } from '@/lib/widgetSnapshot';

import { aimAt } from './loadDerived';
import { loadTargetsHidden } from './pregnancyPrefs';
import { readinessNightsLeft } from './progress';
import type { AppData, Language } from './types';

interface Input extends Pick<AppData, 'days' | 'userData' | 'cycle'> {
  language: Language;
  syncedAt: number | null;
}

export function widgetFileOf({ days, userData, cycle, language, syncedAt }: Input): WidgetFile {
  return buildWidgetFile({
    enabled: userData.widgetValues,
    day: days[days.length - 1],
    syncedAt,
    language,
    readinessNightsLeft: readinessNightsLeft(days, days.length - 1),
    loadTarget: loadTargetsHidden(userData.pregnancyPrefs, cycle) ? null : aimAt(days, days.length - 1, userData.journal),
  });
}
