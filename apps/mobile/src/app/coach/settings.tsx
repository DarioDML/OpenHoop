import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { useCoach } from '@/coach/CoachContext';
import { cleanApiKey } from '@/coach/keyStore';
import { COACH_MODELS, COACH_PROACTIVITY, COACH_TONES, effectiveProactivity, withProactivity, type CoachAccess, type CoachModel, type CoachPrefs, type CoachProactivity } from '@/coach/prefs';
import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { refused } from '@/lib/refusal';
import { featureEnabled } from '@/net/features';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Pill } from '@/ui/Chip';
import { ErrorCard } from '@/ui/coach/parts';
import { Button, Field, RadioRow, Segmented, Toggle } from '@/ui/controls';
import { HealthPage } from '@/ui/health/HealthPage';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { useNotificationSwitch } from '@/ui/manage/notificationSwitch';
import { privacyHref } from '@/ui/privacy/AllowOnlineCard';
import { Sheet } from '@/ui/Sheet';
import { spacing, useTheme } from '@/ui/theme';
import { useButtonAction } from '@/ui/useButtonAction';

const MODEL_LABELS: Record<CoachModel, string> = {
  'claude-sonnet-5-5': 'Sonnet 5.5',
  'claude-opus-5-5': 'Opus 5.5',
  'claude-haiku-5-5': 'Haiku 5.5',
};

type KeyState = 'idle' | 'invalid';
type CoachSheet = 'key' | 'model' | 'tone' | 'checkins';
const SHEETS: readonly CoachSheet[] = ['key', 'model', 'tone', 'checkins'];
const ACCESS_KEYS: readonly (keyof CoachAccess)[] = ['scores', 'journal', 'sensors', 'event'];

function sheetFromParam(value: string | string[] | undefined): CoachSheet | null {
  if (typeof value !== 'string') return null;
  return SHEETS.find((sheet) => sheet === value) ?? null;
}

function PushRow({ proactivity }: { proactivity: CoachProactivity }) {
  const { t } = useT();
  const { userData, updateUserData } = useAppData();
  const notifications = useNotificationSwitch();
  const prefs = userData.notifications;
  const pushOn = prefs.coachCheckins === true;
  const waits = proactivity === 'off' && !pushOn;
  const disabled = !notifications.enabled || waits;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, opacity: disabled ? 0.6 : 1 }} testID="coach-checkins-push">
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <AppText variant="body" style={{ fontWeight: '500' }}>
          {t('set.coachCheckins.push')}
        </AppText>
        {waits ? (
          <AppText variant="label" muted testID="coach-checkins-push-reason">
            {t('set.coachCheckins.pushOff')}
          </AppText>
        ) : null}
      </View>
      <Toggle
        label={t('set.coachCheckins.push')}
        value={pushOn}
        onChange={(coachCheckins) => {
          if (!disabled) void updateUserData({ notifications: { ...prefs, coachCheckins } });
        }}
        disabled={disabled}
        testID="toggle-coach-checkins"
      />
    </View>
  );
}

export default function CoachSettingsScreen() {
  const { t } = useT();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ open?: string }>();
  const { userData, updateUserData } = useAppData();
  const { state, controller } = useCoach();
  const [sheet, setSheet] = useState<CoachSheet | null>(sheetFromParam(params.open));
  const [linkedOpen, setLinkedOpen] = useState(params.open);
  if (params.open !== linkedOpen) {
    setLinkedOpen(params.open);
    setSheet(sheetFromParam(params.open));
  }
  const [keyDraft, setKeyDraft] = useState('');
  const [keyState, setKeyState] = useState<KeyState>('idle');
  const [replacing, setReplacing] = useState(false);
  const prefs = userData.coach;
  const networkOn = featureEnabled(userData.network, 'coach');
  const proactivity = effectiveProactivity(prefs);
  const seen = [...ACCESS_KEYS.filter((key) => prefs.access[key]).map((key) => t(`coach.settings.access.${key}`)), ...(prefs.memory ? [t('coach.settings.access.memory')] : [])];
  const seesSummary = seen.length === 0 ? t('youPrivacy.coachSet.seesNothing') : seen.map((name, index) => (index === 0 ? name : name.toLocaleLowerCase())).join(', ');

  const savePrefs = (next: CoachPrefs): void => {
    void updateUserData({ coach: next });
  };

  const keyField = !state.hasKey || replacing;

  const closeReplace = (): void => {
    setReplacing(false);
    setKeyDraft('');
    setKeyState('idle');
  };

  const saveKey = useButtonAction(async () => {
    if (cleanApiKey(keyDraft) === null) {
      refused();
      setKeyState('invalid');
      return false;
    }
    const stored = await controller.saveKey(keyDraft);
    if (stored) closeReplace();
    else setKeyDraft('');
    return stored;
  });

  const confirmRemoveKey = (): void => {
    Alert.alert(t('coach.settings.removeKeyTitle'), t('coach.settings.removeKeyBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('coach.settings.removeKey'), style: 'destructive', onPress: () => void controller.removeKey().then(closeReplace) },
    ]);
  };

  const confirmDeleteAll = (): void => {
    Alert.alert(t('coach.settings.deleteAllTitle'), t('coach.settings.deleteAllBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () => {
          void controller.deleteAll().then((deleted) => {
            if (deleted) savePrefs({ ...prefs, memoryCategories: {}, checkInReplies: [] });
          });
        },
      },
    ]);
  };

  const close = (): void => setSheet(null);

  return (
    <HealthPage title={t('set.section.coach')} tint="coach" testID="coach-settings">
      {state.error === 'storage' ? <ErrorCard message={t('coach.error.storage')} /> : null}
      <ListGroup>
        <ListRow
          title={t('youPrivacy.coachSet.use')}
          subtitle={prefs.enabled ? t('set.coachEnabled.sub') : t('coach.settings.enabledOff')}
          chevron={false}
          right={<Toggle label={t('youPrivacy.coachSet.use')} value={prefs.enabled} onChange={(enabled) => savePrefs({ ...prefs, enabled })} testID="coach-enabled" />}
          testID="coach-settings-enabled"
        />
        <ListRow
          title={t('youPrivacy.allowed')}
          subtitle={networkOn ? t('youPrivacy.coachSet.onlineOn') : t('youPrivacy.coachSet.onlineOff')}
          value={networkOn ? t('youPrivacy.yes') : t('youPrivacy.no')}
          href={privacyHref('coach')}
          testID="coach-settings-network"
        />
      </ListGroup>

      <CapHeader title={t('youPrivacy.coachSet.answers')} />
      <ListGroup>
        <ListRow
          title={t('youPrivacy.coachSet.key')}
          value={state.hasKey ? t('youPrivacy.coachSet.keySaved') : t('youPrivacy.coachSet.keyNone')}
          onPress={() => setSheet('key')}
          testID="coach-settings-key"
        />
        <ListRow title={t('coach.settings.model')} value={MODEL_LABELS[prefs.model]} onPress={() => setSheet('model')} testID="coach-settings-model" />
        <ListRow title={t('coach.settings.tone')} value={t(`coach.settings.tone.${prefs.tone}`)} onPress={() => setSheet('tone')} testID="coach-settings-tone" />
        <ListRow
          title={t('youPrivacy.coachSet.checkIns')}
          subtitle={t('set.coachCheckins.sub')}
          value={t(`coach.settings.proactivity.${proactivity}`)}
          onPress={() => setSheet('checkins')}
          testID="coach-settings-checkins"
        />
      </ListGroup>

      <CapHeader title={t('youPrivacy.coachSet.knows')} />
      <ListGroup>
        <ListRow title={t('youPrivacy.coachSet.sees')} subtitle={seesSummary} href="/coach/access" testID="coach-settings-access" />
        <ListRow
          title={t('coach.memory.title')}
          subtitle={`${t('set.coachMemory.sub')} · ${t('coach.settings.memoryCount', { count: state.memory.length })}`}
          value={prefs.memory ? t('appSettings.integrations.on') : t('appSettings.integrations.off')}
          href="/coach/memory"
          testID="coach-settings-memory"
        />
        <ListRow title={t('youPrivacy.coachSet.conversations')} subtitle={t('set.coachHistory.sub')} href="/coach/history" testID="coach-settings-history" />
        <ListRow title={t('coach.settings.deleteAll')} subtitle={t('youPrivacy.coachSet.deleteSub')} destructive onPress={confirmDeleteAll} testID="coach-delete-all" />
      </ListGroup>

      <Sheet visible={sheet === 'key'} onClose={close} title={t('youPrivacy.coachSet.key')} testID="coach-key-sheet">
        <View style={{ gap: spacing.sm }}>
          <RadioRow label={t('coach.settings.onDevice')} subtitle={t('coach.settings.onDeviceBody')} selected={false} disabled onSelect={() => undefined} testID="coach-source-device" />
          <RadioRow label={t('coach.settings.ownKey')} subtitle={t('coach.settings.ownKeyBody')} selected onSelect={() => undefined} testID="coach-source-key" />
        </View>
        <Card style={{ gap: spacing.md }}>
          <AppText variant="body" testID="coach-key-status">
            {state.hasKey ? t('coach.settings.keySaved') : t('coach.settings.keyNone')}
          </AppText>
          {keyField ? (
            <>
              <Field
                label={state.hasKey ? t('coach.settings.keyReplace') : t('coach.settings.keyLabel')}
                value={keyDraft}
                onChangeText={(value) => {
                  setKeyDraft(value);
                  setKeyState('idle');
                }}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                importantForAutofill="no"
                error={keyState === 'invalid'}
                hint={keyState === 'invalid' ? t('coach.settings.keyInvalid') : t('coach.settings.keyHint')}
                testID="coach-key-input"
              />
              <Button label={t('coach.settings.saveKey')} variant="secondary" onPress={() => void saveKey.run()} busy={saveKey.busy} disabled={keyDraft.trim() === ''} testID="coach-key-save" />
            </>
          ) : null}
          {state.hasKey ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg }}>
              {replacing ? (
                <Button label={t('common.cancel')} variant="tertiary" compact onPress={closeReplace} testID="coach-key-cancel" />
              ) : (
                <Button label={t('coach.settings.keyReplace')} variant="tertiary" compact onPress={() => setReplacing(true)} testID="coach-key-replace" />
              )}
              <Button label={t('coach.settings.removeKey')} variant="tertiary" compact onPress={confirmRemoveKey} testID="coach-key-remove" />
            </View>
          ) : null}
        </Card>
      </Sheet>

      <Sheet visible={sheet === 'model'} onClose={close} title={t('coach.settings.model')} testID="coach-model-sheet">
        <AppText variant="label" muted>
          {t('coach.settings.claudeModel')}
        </AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {COACH_MODELS.map((model) => (
            <Pill key={model} label={MODEL_LABELS[model]} selected={prefs.model === model} onPress={() => savePrefs({ ...prefs, model })} testID={`coach-model-${model}`} />
          ))}
        </View>
        <AppText variant="caption" muted>
          {t('coach.settings.modelHint')}
        </AppText>
      </Sheet>

      <Sheet visible={sheet === 'tone'} onClose={close} title={t('coach.settings.tone')} testID="coach-tone-sheet">
        <View style={{ gap: spacing.sm }}>
          {COACH_TONES.map((tone) => (
            <RadioRow
              key={tone}
              label={t(`coach.settings.tone.${tone}`)}
              subtitle={t(`coach.settings.tone.${tone}Body`)}
              example={tone === 'numbers' ? { title: t('coach.settings.tone.example'), text: t('coach.settings.tone.numbersExample') } : undefined}
              selected={prefs.tone === tone}
              onSelect={() => savePrefs({ ...prefs, tone })}
              testID={`coach-tone-${tone}`}
            />
          ))}
        </View>
      </Sheet>

      <Sheet visible={sheet === 'checkins'} onClose={close} title={t('youPrivacy.coachSet.checkIns')} subtitle={t('set.coachCheckins.sub')} testID="coach-checkins-sheet">
        <Segmented<CoachProactivity>
          options={COACH_PROACTIVITY.map((value) => ({ value, label: t(`coach.settings.proactivity.${value}`), testID: `coach-proactivity-${value}` }))}
          value={proactivity}
          onChange={(value) => savePrefs(withProactivity(prefs, value))}
          track={colors.surfaceAlt}
          testID="coach-proactivity"
        />
        <AppText variant="label" muted testID="coach-proactivity-body">
          {t(`coach.settings.proactivity.${proactivity}Body`)}
        </AppText>
        <PushRow proactivity={proactivity} />
        <ListGroup>
          <ListRow title={t('coach.checkIn.title')} subtitle={t('set.coachCheckIn.sub')} href="/coach/check-in" testID="coach-settings-check-in" />
        </ListGroup>
      </Sheet>
    </HealthPage>
  );
}
