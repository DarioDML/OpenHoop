import { useEffect, type ReactElement } from 'react';
import { AccessibilityInfo, Keyboard } from 'react-native';

import { useAppData, useUndoOffer } from '@/data/context';
import type { UndoOffer } from '@/data/types';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { isIos } from '@/lib/platform';

import { Snackbar } from './Snackbar';

const MESSAGE: Readonly<Record<UndoOffer['kind'], TranslationKey>> = {
  activity: 'undo.activity',
  body_measurements: 'undo.body',
  cycle_periods: 'undo.period',
  symptom_logs: 'undo.symptom',
  journal_notes: 'undo.note',
  lab_results: 'undo.lab',
  strength_sets: 'undo.set',
  inbox: 'undo.inbox',
};

function OfferedUndo({ offer }: { offer: UndoOffer }): ReactElement {
  const { undoDelete, undoRemoval } = useAppData();
  const { t } = useT();
  return (
    <Snackbar
      testID="undo-bar"
      message={t(MESSAGE[offer.kind])}
      actionLabel={t('activity.undo')}
      announce={false}
      onAction={() => void (offer.kind === 'activity' ? undoDelete() : undoRemoval())}
    />
  );
}

/** What was just deleted, with one tap to get it back. Every page frame shows it, so it is there wherever the deletion led. */
export function UndoBar(): ReactElement | null {
  const offer = useUndoOffer();
  return offer === null ? null : <OfferedUndo offer={offer} />;
}

/** Said once for the whole app, because every page below the open one holds its own bar. */
export function UndoAnnouncer(): null {
  const offer = useUndoOffer();
  const { t } = useT();
  const said = offer === null ? null : t('undo.said', { message: t(MESSAGE[offer.kind]) });
  const until = offer?.until ?? null;
  useEffect(() => {
    if (said === null) return;
    Keyboard.dismiss();
    if (isIos()) AccessibilityInfo.announceForAccessibility(said);
  }, [said, until]);
  return null;
}
