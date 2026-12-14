import { View } from 'react-native';

import { useAppData } from '@/data/context';
import type { PhoneBuzzPrefs } from '@/data/phoneBuzz';
import { useT } from '@/i18n/useT';
import { isIos } from '@/lib/platform';
import { phoneBuzzNative } from '@/lib/phoneBuzzNative';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Button, Toggle } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { BuzzChoices } from '@/ui/phoneBuzz/BuzzChoices';
import { AccessCard, InstallCard, OtherKeyCard } from '@/ui/phoneBuzz/SetupCards';
import { useAddOn } from '@/ui/phoneBuzz/useAddOn';
import { spacing, useTheme } from '@/ui/theme';

function PhoneBuzzPage() {
  const { t } = useT();
  const { colors } = useTheme();
  const { userData, updateUserData } = useAppData();
  const prefs = userData.phoneBuzz;
  const save = (patch: Partial<PhoneBuzzPrefs>): void => {
    void updateUserData({ phoneBuzz: { ...prefs, ...patch } });
  };
  const { state, refresh } = useAddOn(() => {
    if (prefs.on) save({});
  });

  return (
    <SettingsPage title={t('set.phoneBuzz')} testID="phone-buzz-screen">
      <Card style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="band" size={24} color={colors.accent} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="cardTitle">{t('set.phoneBuzz')}</AppText>
            <AppText variant="label" color={prefs.on ? colors.accent : colors.textMuted}>
              {t(prefs.on ? 'buzz.status.on' : 'buzz.status.off')}
            </AppText>
          </View>
          <Toggle label={t('set.phoneBuzz')} value={prefs.on} onChange={(on) => save({ on })} testID="phone-buzz-on" />
        </View>
        <AppText variant="body" soft testID="phone-buzz-what">
          {t('buzz.what')}
        </AppText>
      </Card>

      {prefs.on && (state === 'missing' || state === 'outdated') ? <InstallCard key={state} state={state} onReturn={refresh} /> : null}
      {prefs.on && state === 'other-key' ? <OtherKeyCard /> : null}
      {prefs.on && state === 'no-access' ? <AccessCard /> : null}
      {prefs.on && state === 'ready' ? <BuzzChoices prefs={prefs} quiet={userData.notifications} onChange={save} /> : null}

      {state === 'missing' ? null : (
        <Button label={t('buzz.remove')} variant="outlineDanger" icon="trash" onPress={() => void phoneBuzzNative.removeAddOn()} testID="phone-buzz-remove" />
      )}
    </SettingsPage>
  );
}

export default function PhoneBuzzScreen() {
  const { t } = useT();
  if (!isIos()) return <PhoneBuzzPage />;
  return (
    <SettingsPage title={t('set.phoneBuzz')} testID="phone-buzz-screen">
      <Card style={{ gap: spacing.sm }}>
        <Chip label={t('appSettings.integrations.androidOnly')} testID="phone-buzz-android-only" />
        <AppText variant="body" soft>
          {t('buzz.what')}
        </AppText>
      </Card>
    </SettingsPage>
  );
}
