import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { ADD_ONS, type AddOn } from '@/data/addOns';
import { useT } from '@/i18n/useT';
import { addOnsNative } from '@/lib/addOnsNative';
import { isIos } from '@/lib/platform';
import { AndroidOnlyCard } from '@/ui/addOns/AddOnCard';
import { AddOnFacts } from '@/ui/addOns/AddOnFacts';
import { ADD_ON_CONTENT, type AddOnContent } from '@/ui/addOns/content';
import { AccessButton, AddOnHead, InstallButtons, InstallProblem, OtherCopy, Point, openAccess } from '@/ui/addOns/parts';
import { useAddOns, type AddOnItem } from '@/ui/addOns/useAddOns';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { StateCard } from '@/ui/StateCard';
import { spacing, useTheme } from '@/ui/theme';

interface PartProps {
  item: AddOnItem;
  content: AddOnContent;
}

function RemovedNote({ item, content }: PartProps) {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <Card style={{ flexDirection: 'row' }} testID="add-on-removed">
      <Icon name="info" size={22} color={colors.accent} />
      <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
        <AppText variant="bodyStrong" accessibilityLiveRegion="polite">
          {t('addOns.removed', { name: item.addOn.name })}
        </AppText>
        <AppText variant="body" soft>
          {t(content.removed)}
        </AppText>
      </View>
    </Card>
  );
}

function AccessHelp({ item }: { item: AddOnItem }) {
  const { t } = useT();
  return (
    <>
      <CapHeader title={t('addOns.access.title')} />
      <Card>
        <Point lead={{ number: 1 }}>{t('addOns.access.step1')}</Point>
        <Point lead={{ number: 2 }}>{t('addOns.access.step2', { name: item.addOn.name })}</Point>
        <Point lead={{ number: 3 }}>{t('addOns.access.step3')}</Point>
        <AccessButton item={item} hint={t('addOns.access.warning')} />
      </Card>
      <Card testID="add-on-restricted">
        <AppText variant="cardTitle">{t('buzz.restricted.title')}</AppText>
        <AppText variant="body" soft>
          {t('buzz.restricted.body')}
        </AppText>
        <Button label={t('buzz.restricted.action')} variant="secondary" onPress={() => void addOnsNative.openAppInfo(item.addOn.packageName)} testID="add-on-app-info" />
      </Card>
    </>
  );
}

function InstalledFacts({ item, content }: PartProps) {
  const { t } = useT();
  const { addOn, state, on, versionName } = item;
  return (
    <ListGroup>
      <ListRow title={t(content.settings.title)} subtitle={t(on ? content.settings.on : content.settings.off)} href={addOn.settings} testID="add-on-settings" />
      {addOn.listener === null ? null : (
        <ListRow title={t('addOns.access.row')} subtitle={t(state === 'ready' ? 'addOns.access.allowed' : 'addOns.access.notYet')} onPress={() => openAccess(item)} testID="add-on-access-row" />
      )}
      <ListRow title={t('addOns.version', { version: versionName })} subtitle={t('addOns.version.fits')} testID="add-on-version" />
    </ListGroup>
  );
}

function HowInstalling({ addOn }: { addOn: AddOn }) {
  const { t } = useT();
  return (
    <>
      <CapHeader title={t('addOns.how')} />
      <Card>
        <Point lead={{ number: 1 }}>{t('addOns.how.download')}</Point>
        <Point lead={{ number: 2 }}>{t('addOns.how.confirm')}</Point>
        {addOn.listener === null ? null : <Point lead={{ number: 3 }}>{t('addOns.how.access')}</Point>}
      </Card>
    </>
  );
}

function AddOnPage({ addOn }: { addOn: AddOn }) {
  const { t } = useT();
  const item = useAddOns()(addOn);
  const content = ADD_ON_CONTENT[addOn.id];
  const { state, on } = item;
  const installing = state === 'missing' || state === 'outdated';
  const needsStep = state === 'no-access' && on;
  const working = state === 'ready' || (state === 'no-access' && !on);
  const lead = state === 'outdated' ? t('addOns.outdated', { name: addOn.name, version: item.versionName }) : t(needsStep ? content.without : content.what);
  return (
    <SettingsPage title={addOn.name} footer={installing ? <InstallButtons item={item} /> : undefined} testID={`add-on-page-${addOn.id}`}>
      {item.removed ? <RemovedNote item={item} content={content} /> : null}
      <Card>
        <AddOnHead item={item} />
        <InstallProblem item={item} />
        {state === 'other-key' ? (
          <OtherCopy item={item} />
        ) : (
          <AppText variant="body" soft>
            {lead}
          </AppText>
        )}
      </Card>
      {needsStep ? <AccessHelp item={item} /> : null}
      {working ? <InstalledFacts item={item} content={content} /> : null}
      <AddOnFacts content={content} />
      {state === 'missing' && !item.removed ? <HowInstalling addOn={addOn} /> : null}
      {state === 'missing' || state === 'other-key' ? null : (
        <>
          <CapHeader title={t('addOns.remove')} />
          <Card>
            <AppText variant="body" soft>
              {t(content.remove)}
            </AppText>
            <Button label={t('addOns.remove.action')} variant="outlineDanger" icon="trash" onPress={item.remove} testID={`add-on-remove-${addOn.id}`} />
          </Card>
        </>
      )}
    </SettingsPage>
  );
}

export default function AddOnScreen() {
  const { t } = useT();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const addOn = ADD_ONS.find((known) => known.id === id);
  if (isIos()) {
    return (
      <SettingsPage title={t('set.section.addons')} testID="add-on-ios">
        <AndroidOnlyCard />
      </SettingsPage>
    );
  }
  if (addOn !== undefined) return <AddOnPage addOn={addOn} />;
  return (
    <SettingsPage title={t('set.section.addons')} testID="add-on-unknown">
      <StateCard icon="plug" tone="neutral" title={t('addOns.unknown.title')} body={t('addOns.unknown.body')} actionLabel={t('addOns.unknown.action')} onAction={() => router.replace('/you/add-ons')} />
    </SettingsPage>
  );
}
