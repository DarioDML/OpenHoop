import { useState } from 'react';
import { Alert, View } from 'react-native';

import { useCoach } from '@/coach/CoachContext';
import { promptFor } from '@/coach/controller';
import { cleanApiKey } from '@/coach/keyStore';
import { COACH_MODELS, COACH_PROACTIVITY, COACH_TONES, effectiveProactivity, withProactivity, type CoachAccess, type CoachModel, type CoachPrefs, type CoachProactivity } from '@/coach/prefs';
import { useAppData } from '@/data/context';
import { hiddenMetrics } from '@/data/stealth';
import { useT } from '@/i18n/useT';
import { todayIso } from '@/lib/format';
import { featureEnabled } from '@/net/features';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Pill } from '@/ui/Chip';
import { ErrorCard } from '@/ui/coach/parts';
import { Button, Field, RadioRow, Segmented, Toggle } from '@/ui/controls';
import { HealthPage } from '@/ui/health/HealthPage';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { tile } from '@/ui/manage/tiles';
import { fonts, spacing, useTheme } from '@/ui/theme';

const MODEL_LABELS: Record<CoachModel, string> = {
  'claude-sonnet-5-5': 'Sonnet 5.5',
  'claude-opus-5-5': 'Opus 5.5',
  'claude-haiku-5-5': 'Haiku 5.5',
};

type KeyState = 'idle' | 'invalid';
const ACCESS_ROWS: readonly (keyof CoachAccess)[] = ['scores', 'journal', 'sensors', 'event'];

export default function CoachSettingsScreen() {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { days, userData, updateUserData, settings, journalNotes } = useAppData();
  const { state, controller } = useCoach();
  const [keyDraft, setKeyDraft] = useState('');
  const [keyState, setKeyState] = useState<KeyState>('idle');
  const [replacing, setReplacing] = useState(false);
  const prefs = userData.coach;
  const networkOn = featureEnabled(userData.network, 'coach');
  const proactivity = effectiveProactivity(prefs);
  const sees = promptFor({ days, today: todayIso(new Date()), language, units: settings.units, prefs, journal: userData.journal, journalNotes, feelingWellDay: userData.feelingWellDay, event: userData.event, hidden: hiddenMetrics(userData.stealthMode) }, state.memory);

  const savePrefs = (next: CoachPrefs): void => {
    void updateUserData({ coach: next });
  };

  const setAccess = (key: keyof CoachAccess, value: boolean): void => {
    savePrefs({ ...prefs, access: { ...prefs.access, [key]: value } });
  };

  const keyField = !state.hasKey || replacing;

  const closeReplace = (): void => {
    setReplacing(false);
    setKeyDraft('');
    setKeyState('idle');
  };

  const saveKey = async (): Promise<void> => {
    if (cleanApiKey(keyDraft) === null) {
      setKeyState('invalid');
      return;
    }
    if (await controller.saveKey(keyDraft)) closeReplace();
    else setKeyDraft('');
  };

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

  return (
    <HealthPage title={t('coach.settings.title')} tint="coach" testID="coach-settings">
      {state.error === 'storage' ? <ErrorCard message={t('coach.error.storage')} /> : null}
      <ListGroup>
        <ListRow
          title={t('coach.settings.enabled')}
          subtitle={prefs.enabled ? t('coach.settings.enabledOn') : t('coach.settings.enabledOff')}
          chevron={false}
          right={<Toggle label={t('coach.settings.enabled')} value={prefs.enabled} onChange={(enabled) => savePrefs({ ...prefs, enabled })} testID="coach-enabled" />}
          testID="coach-settings-enabled"
        />
      </ListGroup>
      <ListGroup>
        <ListRow
          icon={tile(colors, networkOn ? 'link' : 'offline', networkOn ? 'positive' : 'neutral')}
          title={networkOn ? t('coach.settings.networkOn') : t('coach.settings.networkOff')}
          subtitle={t('coach.settings.networkBody')}
          href={{ pathname: '/you', params: { section: 'privacy' } }}
          testID="coach-settings-network"
        />
      </ListGroup>

      <CapHeader title={t('coach.settings.model')} />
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
            <Button label={t('coach.settings.saveKey')} variant="secondary" onPress={() => void saveKey()} disabled={keyDraft.trim() === ''} testID="coach-key-save" />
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
        <View style={{ borderTopWidth: 1, borderTopColor: colors.border }} />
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
      </Card>

      <CapHeader title={t('coach.settings.tone')} />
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

      <CapHeader title={t('coach.settings.proactivity')} />
      <Segmented<CoachProactivity>
        options={COACH_PROACTIVITY.map((value) => ({ value, label: t(`coach.settings.proactivity.${value}`), testID: `coach-proactivity-${value}` }))}
        value={proactivity}
        onChange={(value) => savePrefs(withProactivity(prefs, value))}
        testID="coach-proactivity"
      />
      <AppText variant="label" muted testID="coach-proactivity-body">
        {t(`coach.settings.proactivity.${proactivity}Body`)}
      </AppText>

      <CapHeader title={t('coach.settings.access')} />
      <ListGroup>
        {ACCESS_ROWS.map((key) => (
          <ListRow
            key={key}
            title={t(`coach.settings.access.${key}`)}
            subtitle={t(`coach.settings.access.${key}Body`)}
            chevron={false}
            right={<Toggle label={t(`coach.settings.access.${key}`)} value={prefs.access[key]} onChange={(value) => setAccess(key, value)} testID={`coach-access-${key}`} />}
            testID={`coach-access-row-${key}`}
          />
        ))}
        <ListRow
          title={t('coach.settings.access.memory')}
          subtitle={t('coach.settings.access.memoryBody')}
          chevron={false}
          right={<Toggle label={t('coach.settings.access.memory')} value={prefs.memory} onChange={(memory) => savePrefs({ ...prefs, memory })} testID="coach-access-memory" />}
          testID="coach-access-row-memory"
        />
      </ListGroup>

      <ListGroup>
        <ListRow
          title={t('coach.memory.title')}
          subtitle={t('coach.settings.memoryCount', { count: state.memory.length })}
          value={prefs.memory ? t('appSettings.integrations.on') : t('appSettings.integrations.off')}
          href="/coach/memory"
          testID="coach-settings-memory"
        />
        <ListRow
          title={t('coach.checkIn.title')}
          subtitle={t(`coach.settings.proactivity.${proactivity}`)}
          href="/coach/check-in"
          testID="coach-settings-check-in"
        />
      </ListGroup>

      <CapHeader title={t('coach.settings.seesTitle')} />
      <Card style={{ gap: spacing.md }}>
        <AppText variant="label" muted testID="coach-sees-note">
          {prefs.enabled ? t('coach.settings.seesBody') : t('coach.settings.seesOff')}
        </AppText>
        <AppText variant="caption" selectable muted={!prefs.enabled} style={{ fontFamily: fonts.mono }} testID="coach-sees">
          {sees}
        </AppText>
      </Card>

      <Button label={t('coach.settings.deleteAll')} variant="danger" onPress={confirmDeleteAll} testID="coach-delete-all" />
    </HealthPage>
  );
}
