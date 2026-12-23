import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';

import { ADD_ON_CONTENT } from './content';
import { AboutRow, AccessButton, AddOnHead, InstallButtons, InstallProblem, OtherCopy } from './parts';
import type { AddOnItem } from './useAddOns';

export function AndroidOnlyCard() {
  const { t } = useT();
  return (
    <Card testID="add-ons-android-only">
      <Chip label={t('appSettings.integrations.androidOnly')} />
      <AppText variant="body" soft>
        {t('addOns.androidOnly')}
      </AppText>
    </Card>
  );
}

/** An add-on in the list while the wearer can or must do something with it. */
export function AddOnCard({ item }: { item: AddOnItem }) {
  const { t } = useT();
  const { addOn, state } = item;
  const content = ADD_ON_CONTENT[addOn.id];
  const testID = `add-on-card-${addOn.id}`;

  if (state === 'other-key') {
    return (
      <Card testID={testID}>
        <AddOnHead item={item} />
        <OtherCopy item={item} />
        <AboutRow item={item} last />
      </Card>
    );
  }
  if (state === 'no-access') {
    return (
      <Card testID={testID}>
        <AddOnHead item={item} />
        <AppText variant="body" soft>
          {t(content.access)}
        </AppText>
        <AccessButton item={item} hint={t('addOns.access.hint', { name: addOn.name })} />
        <AboutRow item={item} last />
      </Card>
    );
  }
  return (
    <Card testID={testID}>
      <AddOnHead item={item} />
      <InstallProblem item={item} />
      {item.step.kind === 'failed' || item.step.kind === 'closed' ? null : (
        <AppText variant="body" soft>
          {state === 'outdated' ? t('addOns.outdated', { name: addOn.name, version: item.versionName }) : t(content.what)}
        </AppText>
      )}
      <AboutRow item={item} />
      <InstallButtons item={item} />
    </Card>
  );
}
