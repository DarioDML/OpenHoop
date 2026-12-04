import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { parseNotes } from '@/lib/updates/notesBlocks';
import { notesFor } from '@/lib/updates/whatsNew';
import { Button } from '@/ui/controls';
import { Sheet } from '@/ui/Sheet';

import { ReleaseNotes } from './ReleaseNotes';

export function WhatsNewSheet() {
  const { t } = useT();
  const { whatsNew, dismissWhatsNew } = useAppData();
  const notes = whatsNew === null ? null : notesFor(whatsNew);
  if (whatsNew === null || notes === null) return null;
  return (
    <Sheet
      visible
      onClose={dismissWhatsNew}
      title={t('update.whatsNewTitle', { version: whatsNew })}
      footer={<Button label={t('update.close')} onPress={dismissWhatsNew} testID="whats-new-done" />}
      testID="whats-new"
    >
      <ReleaseNotes blocks={parseNotes(notes)} />
    </Sheet>
  );
}
