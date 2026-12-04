import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { acceptOffer, showOffer } from '@/lib/updates/offer';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { spacing, useTheme } from '@/ui/theme';

export function UpdateOfferCard() {
  const { t } = useT();
  const { colors } = useTheme();
  const { userData, updateUserData, setNotificationsEnabled, checkForUpdate } = useAppData();
  if (!showOffer(userData)) return null;

  const accept = async (): Promise<void> => {
    const notificationsOn = userData.notifications.enabled;
    const saved = await updateUserData(acceptOffer(userData));
    if (!saved) return;
    if (!notificationsOn) await setNotificationsEnabled(true);
    await checkForUpdate();
  };

  return (
    <Card tone="accent" style={{ gap: spacing.md }} testID="update-offer">
      <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' }}>
        <Icon name="download" color={colors.accent} size={22} />
        <View style={{ flex: 1, gap: spacing.xs }}>
          <AppText variant="bodyStrong">{t('update.offer.title')}</AppText>
          <AppText variant="label" muted>
            {t('update.offer.body')}
          </AppText>
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Button label={t('update.offer.yes')} onPress={() => void accept()} testID="update-offer-yes" />
        <Button label={t('update.offer.no')} variant="secondary" onPress={() => void updateUserData({ updateOffer: 'no' })} testID="update-offer-no" />
      </View>
    </Card>
  );
}
