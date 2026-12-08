import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { formatAgo, formatClock, formatWeekdayDate } from '@/lib/format';
import { BATTERY_SILENCE_MS, BATTERY_SILENCE_PERCENT, batteryAlertId, batteryWentQuiet } from '@/lib/notificationPlan';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button, Toggle } from '@/ui/controls';
import { useNotificationSwitch } from '@/ui/manage/notificationSwitch';
import { spacing, useTheme } from '@/ui/theme';

function clockAt(epochS: number): string {
  return formatClock(epochS, deviceTzOffsetS(new Date(epochS * 1000)));
}

export function LowBatteryCard({ nowS }: { nowS: number }) {
  const { device, inbox } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const percent = device.syncBatteryPercent ?? null;
  const lastSyncAt = device.lastSyncAt;
  if (percent === null || lastSyncAt === null || !batteryWentQuiet(percent, lastSyncAt, nowS)) return null;
  const day = formatWeekdayDate(unixToIsoDate(lastSyncAt, deviceTzOffsetS(new Date(lastSyncAt * 1000))), language);
  const sent = inbox.find((entry) => entry.id === batteryAlertId(lastSyncAt * 1000) && entry.at <= nowS * 1000);
  return (
    <Card style={{ gap: spacing.sm }} testID="band-low-battery">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <AppText variant="display" numeric color={colors.warning}>
          {`${percent}${t('unit.percent')}`}
        </AppText>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <AppText variant="cardTitle">{t('bandPage.lowBattery.cardTitle')}</AppText>
          <AppText variant="label" muted>
            {t('bandPage.lowBattery.cardWhen', { day, time: clockAt(lastSyncAt), ago: formatAgo(t, nowS, lastSyncAt) })}
          </AppText>
        </View>
      </View>
      <AppText variant="body" soft>
        {sent === undefined
          ? t('bandPage.lowBattery.cardBody')
          : `${t('bandPage.lowBattery.cardBody')} ${t('bandPage.lowBattery.cardSent', { time: clockAt(Math.floor(sent.at / 1000)) })}`}
      </AppText>
    </Card>
  );
}

export function LowBatteryReminderRow() {
  const { userData, updateUserData } = useAppData();
  const notifications = useNotificationSwitch();
  const { t } = useT();
  const prefs = userData.notifications;
  const on = prefs.lowBattery !== false;
  return (
    <View style={{ paddingVertical: spacing.md, gap: spacing.sm }} testID="low-battery-row">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View style={{ flex: 1, gap: 3 }}>
          <AppText variant="body" style={{ fontWeight: '500' }}>
            {t('bandPage.lowBattery.title')}
          </AppText>
          <AppText variant="label" muted>
            {t('bandPage.lowBattery.body', { percent: BATTERY_SILENCE_PERCENT, hours: BATTERY_SILENCE_MS / 3_600_000 })}
          </AppText>
        </View>
        <Toggle
          label={t('bandPage.lowBattery.title')}
          value={on}
          onChange={(lowBattery) => void updateUserData({ notifications: { ...prefs, lowBattery } })}
          testID="low-battery-toggle"
        />
      </View>
      {on && !notifications.enabled ? (
        <View style={{ gap: spacing.xs, alignItems: 'flex-start' }} testID="low-battery-notifications-off">
          <AppText variant="caption" muted>
            {t('bandPage.lowBattery.notifOff')}
          </AppText>
          <Button
            variant="tertiary"
            compact
            label={notifications.blocked ? t('appSettings.openSystemSettings') : t('bandPage.lowBattery.notifOn')}
            onPress={notifications.blocked ? notifications.openSettings : () => notifications.toggle(true)}
            disabled={notifications.busy}
            testID="low-battery-notifications-on"
          />
        </View>
      ) : null}
    </View>
  );
}
