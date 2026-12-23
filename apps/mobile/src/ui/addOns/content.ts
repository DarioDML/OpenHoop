import type { AddOnId } from '@/data/addOns';
import type { TranslationKey } from '@/i18n';
import type { IconName } from '@/ui/Icon';

interface Line {
  icon: IconName;
  text: TranslationKey;
}

export interface AddOnContent {
  icon: IconName;
  what: TranslationKey;
  /** Why the add-on needs notification access, and what happens without it. */
  access: TranslationKey;
  without: TranslationKey;
  settings: { title: TranslationKey; on: TranslationKey; off: TranslationKey };
  does: readonly { title: TranslationKey; sub: TranslationKey }[];
  uses: readonly Line[];
  usesNot: readonly Line[];
  seesNote: TranslationKey;
  why: TranslationKey;
  remove: TranslationKey;
  removed: TranslationKey;
  /** The page in docs/ about a blocked install, without its extension. */
  guide: string;
}

export const ADD_ON_CONTENT: Readonly<Record<AddOnId, AddOnContent>> = {
  buzz: {
    icon: 'band',
    what: 'addOns.buzz.what',
    access: 'addOns.buzz.access',
    without: 'addOns.buzz.without',
    settings: { title: 'addOns.buzz.settings', on: 'addOns.buzz.settings.sub', off: 'addOns.buzz.settings.off' },
    does: [
      { title: 'addOns.buzz.calls', sub: 'addOns.buzz.calls.sub' },
      { title: 'addOns.buzz.alarms', sub: 'addOns.buzz.alarms.sub' },
      { title: 'addOns.buzz.apps', sub: 'addOns.buzz.apps.sub' },
    ],
    uses: [
      { icon: 'widget', text: 'addOns.buzz.uses.app' },
      { icon: 'bell', text: 'addOns.buzz.uses.kind' },
      { icon: 'filter', text: 'addOns.buzz.uses.mark' },
    ],
    usesNot: [
      { icon: 'eyeOff', text: 'addOns.buzz.not.text' },
      { icon: 'offline', text: 'addOns.buzz.not.online' },
      { icon: 'file', text: 'addOns.buzz.not.list' },
    ],
    seesNote: 'addOns.buzz.sees.note',
    why: 'addOns.buzz.why',
    remove: 'addOns.buzz.remove',
    removed: 'addOns.buzz.removed',
    guide: 'phone-buzz',
  },
};
