import { useState } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import type { UnpairResult } from '@/data/types';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Button, Field } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { codeMatches, serialCode } from '@/ui/manage/safetyCode';
import { SheetScreen } from '@/ui/SheetScreen';
import { radius, spacing, useTheme } from '@/ui/theme';
import { goBack } from '@/ui/TopBar';

export default function SafetyLockScreen() {
  const { t } = useT();
  const { colors } = useTheme();
  const { device, unpairBand } = useAppData();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<UnpairResult | null>(null);
  const fromSerial = serialCode(device.serial);
  const code = fromSerial ?? t('danger.command');
  const matches = codeMatches(typed, code);

  const confirm = async (): Promise<void> => {
    if (!matches || busy) return;
    setBusy(true);
    const result = await unpairBand();
    setBusy(false);
    setTyped('');
    if (result === null) goBack();
    else setOutcome(result);
  };

  if (outcome !== null) {
    return (
      <SheetScreen title={t('device.safety.title')} testID="safety-lock" footer={<Button label={t('common.done')} onPress={goBack} testID="unpair-done" />}>
        <View style={{ alignItems: 'center', gap: spacing.sm }} testID={`unpair-${outcome.bond}`}>
          <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="band" color={colors.text} size={24} />
          </View>
          <AppText variant="title" accessibilityRole="header" style={{ textAlign: 'center' }}>
            {t('device.safety.done')}
          </AppText>
          <AppText variant="body" muted style={{ textAlign: 'center' }}>
            {t(outcome.bond === 'forgotten' ? 'device.safety.doneBody' : 'device.safety.doneSettings')}
          </AppText>
          {outcome.alarmStillSet ? (
            <AppText variant="label" muted style={{ textAlign: 'center' }} testID="unpair-alarm-left">
              {t('device.safety.alarmLeft')}
            </AppText>
          ) : null}
        </View>
      </SheetScreen>
    );
  }

  return (
    <SheetScreen
      title={t('device.safety.title')}
      testID="safety-lock"
      footer={
        <View style={{ gap: spacing.sm }}>
          <View testID="safety-keeps-history" style={{ flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceAlt }}>
            <Icon name="info" color={colors.textMuted} size={16} />
            <AppText variant="caption" style={{ flex: 1, minWidth: 0 }}>
              {t('device.safety.keepsHistory')}
            </AppText>
          </View>
          <Button label={t('device.unpair')} variant="outlineDanger" disabled={!matches || busy} onPress={() => void confirm()} testID="danger-confirm" />
          <Button label={t('common.cancel')} onPress={goBack} disabled={busy} testID="safety-cancel" />
        </View>
      }>
      <View style={{ alignItems: 'center', gap: spacing.sm }}>
        <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: colors.negativeSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="lock" color={colors.negative} size={24} />
        </View>
        <AppText variant="title" accessibilityRole="header" style={{ textAlign: 'center' }}>
          {t('device.safety.question')}
        </AppText>
        <AppText variant="body" muted style={{ textAlign: 'center' }}>
          {t('device.safety.sheetBody')}
        </AppText>
        {device.backlogPages !== null && device.backlogPages > 0 ? (
          <AppText variant="label" muted style={{ textAlign: 'center' }} testID="safety-backlog">
            {t('device.safety.backlog', { count: device.backlogPages })}
          </AppText>
        ) : null}
      </View>
      <Field
        label={t('device.safety.typeLabel', { code })}
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={12}
        returnKeyType="done"
        onSubmitEditing={() => void confirm()}
        hint={fromSerial === null ? t('device.safety.noSerialHint') : t('device.safety.serialHint')}
        testID="danger-input"
      />
      <AppText variant="caption" muted>
        {t('device.safety.howBody')}
      </AppText>
    </SheetScreen>
  );
}
