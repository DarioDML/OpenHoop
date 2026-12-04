import Constants from 'expo-constants';
import { router } from 'expo-router';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { pickUpdate } from '@/lib/updates/releases';
import { featureEnabled } from '@/net/features';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Icon } from '@/ui/Icon';
import { spacing, useTheme } from '@/ui/theme';

export function UpdateBanner() {
  const { t } = useT();
  const { colors } = useTheme();
  const { update, userData } = useAppData();
  const newer = update.available === null || !featureEnabled(userData.network, 'updates') ? null : pickUpdate([update.available], Constants.expoConfig?.version ?? '0');
  if (newer === null) return null;
  return (
    <Card tone="accent" onPress={() => router.push('/update')} accessibilityLabel={t('update.available', { version: newer.version })} testID="update-banner">
      <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
        <Icon name="download" color={colors.accent} size={22} />
        <View style={{ flex: 1, gap: spacing.xs }}>
          <AppText variant="bodyStrong">{t('update.available', { version: newer.version })}</AppText>
          <AppText variant="label" muted>
            {t('notif.update.body')}
          </AppText>
        </View>
        <Icon name="chevronRight" color={colors.textSoft} size={18} />
      </View>
    </Card>
  );
}
