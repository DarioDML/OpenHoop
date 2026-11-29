import type { SleepStage } from '@openhoop/analytics';

import type { TranslationKey } from '@/i18n';

export function stageLabel(stage: SleepStage): TranslationKey {
  return stage === 'deep' ? 'lastNight.deep' : `stage.${stage}`;
}
