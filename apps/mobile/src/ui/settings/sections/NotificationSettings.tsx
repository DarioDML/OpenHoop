import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { COACH_PROACTIVITY, coachActive, effectiveProactivity, withProactivity, type CoachProactivity } from '@/coach/prefs';
import { useAppData } from '@/data/context';
import type { NotificationPrefs } from '@/data/userData';
import { useT } from '@/i18n/useT';
import { isIos } from '@/lib/platform';
import { DATA_AT_RISK_DAYS, clockMinutes } from '@/lib/notificationPlan';
import { AppText } from '@/ui/AppText';
import { Chip } from '@/ui/Chip';
import { Button, Field, Toggle } from '@/ui/controls';
import { NOTIFICATION_PRESETS, presetChoice, presetOf, type NotificationPreset } from '@/ui/manage/notificationPresets';
import { useNotificationSwitch } from '@/ui/manage/notificationSwitch';
import { Sheet } from '@/ui/Sheet';
import { spacing, useTheme } from '@/ui/theme';

import { choice, SettingsGroup, type SettingBindings, type SettingFilter } from '../SettingRowView';

interface QuietFieldProps {
  label: string;
  value: string;
  onSave: (clock: string) => void;
  disabled: boolean;
  testID: string;
}

function QuietField({ label, value, onSave, disabled, testID }: QuietFieldProps) {
  const { t } = useT();
  const [text, setText] = useState(value);
  const [invalid, setInvalid] = useState(false);
  const commit = (): void => {
    const trimmed = text.trim();
    if (clockMinutes(trimmed) === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (trimmed !== value) onSave(trimmed);
  };
  return (
    <Field
      testID={testID}
      label={label}
      value={text}
      editable={!disabled}
      onChangeText={setText}
      onEndEditing={commit}
      onSubmitEditing={commit}
      keyboardType="numbers-and-punctuation"
      maxLength={5}
      error={invalid}
      hint={invalid ? t('appSettings.quietInvalid') : undefined}
    />
  );
}

export function NotificationSettings({ show }: { show: SettingFilter }) {
  const { t } = useT();
  const { colors } = useTheme();
  const { userData, updateUserData } = useAppData();
  const [quietOpen, setQuietOpen] = useState(false);
  const prefs = userData.notifications;
  const notifications = useNotificationSwitch();
  const off = !notifications.enabled;
  const preset = presetOf(prefs);
  const coachReady = coachActive(userData.coach, userData.network);
  const proactivity = effectiveProactivity(userData.coach);
  const pushOn = prefs.coachCheckins === true;
  const pushWaitsForCheckIns = proactivity === 'off' && !pushOn;
  const pushDisabled = off || pushWaitsForCheckIns;
  const savePrefs = (patch: Partial<NotificationPrefs>): void => {
    void updateUserData({ notifications: { ...prefs, ...patch } });
  };
  const toggle = (on: boolean, onChange: (next: boolean) => void, controlTestID: string) => ({ kind: 'toggle' as const, on, onChange, disabled: off, controlTestID });

  const bindings: SettingBindings = {
    notificationsAllow: {
      kind: 'toggle',
      on: notifications.enabled,
      onChange: notifications.toggle,
      disabled: notifications.busy,
      controlTestID: 'toggle-notifications',
      extra: notifications.blocked ? (
        <View style={{ gap: spacing.sm }} testID="notifications-blocked">
          <AppText variant="label" color={colors.warning}>
            {t('appSettings.notificationsBlocked')}
          </AppText>
          <Button variant="tertiary" label={t('appSettings.openSystemSettings')} onPress={notifications.openSettings} />
        </View>
      ) : undefined,
    },
    notificationAmount: choice<NotificationPreset | 'custom'>(
      preset ?? 'custom',
      NOTIFICATION_PRESETS.map((value) => ({ value, label: t(`appSettings.preset.${value}`) })),
      (next) => {
        if (next !== 'custom' && !off) savePrefs(presetChoice(next));
      },
      {
        controlTestID: 'notification-preset',
        disabled: off,
        extra:
          preset === null ? (
            <AppText variant="caption" muted testID="notification-preset-custom">
              {t('appSettings.preset.custom')}
            </AppText>
          ) : undefined,
      },
    ),
    morningDigest: toggle(prefs.morningDigest, (morningDigest) => savePrefs({ morningDigest }), 'toggle-morning-digest'),
    syncProblems: { ...toggle(prefs.syncProblems, (syncProblems) => savePrefs({ syncProblems }), 'toggle-sync-problems'), sub: t('appSettings.syncProblemsBody', { days: DATA_AT_RISK_DAYS }) },
    goalHits: toggle(prefs.goals, (goals) => savePrefs({ goals }), 'toggle-goals'),
    strengthLockScreen: isIos()
      ? { kind: 'info', status: <Chip label={t('appSettings.integrations.androidOnly')} small testID="strength-lock-android-only" />, statusRight: true }
      : {
          kind: 'toggle',
          on: prefs.strengthLockScreen !== false,
          onChange: (strengthLockScreen) => savePrefs({ strengthLockScreen }),
          controlTestID: 'toggle-strength-lock',
          extra:
            notifications.blocked && prefs.strengthLockScreen !== false ? (
              <AppText variant="label" color={colors.warning} testID="strength-lock-blocked">
                {t('appSettings.notificationsBlocked')}
              </AppText>
            ) : undefined,
        },
    appUpdates: toggle(prefs.appUpdates !== false, (appUpdates) => savePrefs({ appUpdates }), 'toggle-app-updates'),
    coachCheckins: choice<CoachProactivity>(
      proactivity,
      COACH_PROACTIVITY.map((value) => ({ value, label: t(`coach.settings.proactivity.${value}`), testID: `coach-checkins-${value}` })),
      (next) => void updateUserData({ coach: withProactivity(userData.coach, next) }),
      {
        controlTestID: 'coach-checkins',
        sub: coachReady ? t('set.coachCheckins.sub') : t('set.coachCheckins.off'),
        extra: (
          <>
            <AppText variant="caption" muted testID="coach-checkins-body">
              {t(`coach.settings.proactivity.${proactivity}Body`)}
            </AppText>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, opacity: pushDisabled ? 0.6 : 1 }} testID="coach-checkins-push">
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <AppText variant="body" style={{ fontWeight: '500' }}>
                  {t('set.coachCheckins.push')}
                </AppText>
                {pushWaitsForCheckIns ? (
                  <AppText variant="label" muted testID="coach-checkins-push-reason">
                    {t('set.coachCheckins.pushOff')}
                  </AppText>
                ) : null}
              </View>
              <Toggle
                label={t('set.coachCheckins.push')}
                value={pushOn}
                onChange={(coachCheckins) => {
                  if (!pushDisabled) savePrefs({ coachCheckins });
                }}
                disabled={pushDisabled}
                testID="toggle-coach-checkins"
              />
            </View>
          </>
        ),
      },
    ),
    phoneBuzz: isIos()
      ? { kind: 'info', status: <Chip label={t('appSettings.integrations.androidOnly')} small testID="phone-buzz-android-only" />, statusRight: true }
      : { kind: 'press', value: t(userData.phoneBuzz.on ? 'buzz.status.on' : 'buzz.status.off'), onPress: () => router.push('/settings/phone-buzz') },
    quietHours: {
      kind: 'press',
      value: t('set.quietHours.value', { from: prefs.quietStart, until: prefs.quietEnd }),
      onPress: () => setQuietOpen(true),
    },
  };

  return (
    <SettingsGroup
      section="notifications"
      show={show}
      bindings={bindings}
      footer={
        <AppText variant="caption" muted>
          {t('appSettings.notificationsLocal')}
        </AppText>
      }>
      <Sheet visible={quietOpen} onClose={() => setQuietOpen(false)} title={t('set.quietHours')} subtitle={t('appSettings.quietHint')} testID="quiet-sheet">
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <View style={{ flex: 1 }}>
            <QuietField
              key={`start-${prefs.quietStart}`}
              label={t('appSettings.quietFrom')}
              value={prefs.quietStart}
              onSave={(quietStart) => savePrefs({ quietStart })}
              disabled={off}
              testID="quiet-start"
            />
          </View>
          <View style={{ flex: 1 }}>
            <QuietField
              key={`end-${prefs.quietEnd}`}
              label={t('appSettings.quietUntil')}
              value={prefs.quietEnd}
              onSave={(quietEnd) => savePrefs({ quietEnd })}
              disabled={off}
              testID="quiet-end"
            />
          </View>
        </View>
      </Sheet>
    </SettingsGroup>
  );
}
