import { useEffect, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';

import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Field } from '@/ui/controls';
import { Icon, type IconName } from '@/ui/Icon';
import { radius, spacing, useTheme } from '@/ui/theme';

interface PassphraseFieldProps {
  label: string;
  value: string;
  onChange: (next: string) => void;
  hint?: string;
  error?: boolean;
  testID: string;
}

/** A passphrase box that can show what was typed until the app leaves the screen; password managers are kept out. */
export function PassphraseField({ label, value, onChange, hint, error = false, testID }: PassphraseFieldProps) {
  const { t } = useT();
  const { colors } = useTheme();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') setShown(false);
    });
    return () => subscription.remove();
  }, []);

  return (
    <View style={{ gap: spacing.xs }}>
      <Field
        label={label}
        value={value}
        onChangeText={onChange}
        secureTextEntry={!shown}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        textContentType="none"
        importantForAutofill="no"
        error={error}
        hint={hint}
        style={{ paddingRight: 56 }}
        testID={testID}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(shown ? 'make.hide' : 'make.show')}
        onPress={() => setShown((now) => !now)}
        testID={`${testID}-show`}
        style={{ position: 'absolute', right: 4, top: 26, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="eye" size={20} color={colors.textSoft} />
      </Pressable>
    </View>
  );
}

export function StrengthMeter({ level, text }: { level: number; text: string }) {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <View style={{ gap: spacing.xs }} accessible accessibilityLabel={`${t('make.strength.label', { level })}. ${text}`} testID="make-strength">
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {[1, 2, 3, 4].map((step) => (
          <View key={step} style={{ flex: 1, height: 6, borderRadius: radius.pill, backgroundColor: step <= level ? colors.accent : colors.surface3 }} />
        ))}
      </View>
      <AppText variant="label" soft>
        {text}
      </AppText>
    </View>
  );
}

/** A bar that moves without a percentage: SQLCipher copies in one step. */
export function BusyBar({ testID }: { testID?: string }) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="progressbar" style={{ height: 10, borderRadius: radius.pill, backgroundColor: colors.surface3, overflow: 'hidden' }} testID={testID}>
      <View style={{ width: '40%', height: 10, borderRadius: radius.pill, backgroundColor: colors.accent }} />
    </View>
  );
}

export function FileCard({ name, detail, testID }: { name: string; detail: string; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }} testID={testID}>
      <View style={{ width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="lock" size={20} color={colors.text} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <AppText variant="bodyStrong">{name}</AppText>
        <AppText variant="label" muted>
          {detail}
        </AppText>
      </View>
    </Card>
  );
}

export function ProblemCard({ title, body, footer, testID }: { title: TranslationKey; body: TranslationKey; footer?: TranslationKey; testID?: string }) {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <Card tone="warning" style={{ gap: spacing.sm }} testID={testID}>
      <AppText variant="bodyStrong" color={colors.warning}>
        {t(title)}
      </AppText>
      <AppText variant="body">{t(body)}</AppText>
      {footer === undefined ? null : (
        <AppText variant="label" muted>
          {t(footer)}
        </AppText>
      )}
    </Card>
  );
}

export function TodoRow({ icon, title, body, onPress, testID }: { icon: IconName; title: string; body: string; onPress?: () => void; testID?: string }) {
  const { colors } = useTheme();
  const content = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm }}>
      <View style={{ width: 36, height: 36, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={18} color={colors.textSoft} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <AppText variant="body">{title}</AppText>
        <AppText variant="label" muted>
          {body}
        </AppText>
      </View>
      {onPress === undefined ? null : <Icon name="chevronRight" size={18} color={colors.textMuted} />}
    </View>
  );
  if (onPress === undefined) return <View testID={testID}>{content}</View>;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} testID={testID} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      {content}
    </Pressable>
  );
}
