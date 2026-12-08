import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { renameCheck, type RenameCheck } from '@/data/bandClock';
import { useAppData } from '@/data/context';
import type { TFunction } from '@/i18n/useT';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS } from '@/lib/dates';
import { formatClock } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button, Field } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { Screen } from '@/ui/Screen';
import { Sheet } from '@/ui/Sheet';
import { radius, spacing, useTheme } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

type Step = { kind: 'closed' } | { kind: 'confirm' } | { kind: 'sending' } | { kind: 'done'; name: string; at: number } | { kind: 'failed' };

const INPUT_MAX_CHARS = 32;

function hintFor(t: TFunction, check: RenameCheck): string {
  switch (check.kind) {
    case 'empty':
      return t('bandRename.empty');
    case 'same':
      return t('bandRename.same');
    case 'over':
      return t('bandRename.over', { count: check.bytes - check.max });
    case 'ok':
      return t('bandRename.left', { count: check.max - check.bytes });
  }
}

export default function BandRenameScreen() {
  const { t } = useT();
  const { colors } = useTheme();
  const { device, bandActions } = useAppData();
  const [name, setName] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'closed' });
  const current = device.bandName?.name ?? null;
  const shownCurrent = current ?? t('band.unknown');
  const check = renameCheck(name, current);
  const over = check.kind === 'over';
  const wanted = name.trim();
  const rename = bandActions.rename;
  const busy = device.connection === 'syncing' || device.connection === 'connecting';
  const readName = bandActions.readName;

  useEffect(() => {
    if (!busy && readName !== undefined) void readName();
  }, [busy, readName]);
  const ready = check.kind === 'ok' && rename !== undefined && !busy;

  const send = async (): Promise<void> => {
    if (rename === undefined) return;
    setStep({ kind: 'sending' });
    const ok = await rename(wanted);
    setStep(ok ? { kind: 'done', name: wanted, at: Math.floor(Date.now() / 1000) } : { kind: 'failed' });
  };

  const close = (): void => {
    if (step.kind === 'sending') return;
    if (step.kind === 'done') {
      setName('');
      setStep({ kind: 'closed' });
      router.back();
      return;
    }
    setStep({ kind: 'closed' });
  };

  const fromTo = (
    <View style={{ gap: spacing.sm, padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surfaceAlt }} testID="rename-from-to">
      {[
        { key: 'from', label: t('bandRename.from'), value: shownCurrent, strong: false },
        { key: 'to', label: t('bandRename.to'), value: wanted, strong: true },
      ].map((row) => (
        <View key={row.key} style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.md }}>
          <AppText variant="label" muted style={{ width: 48 }}>
            {row.label}
          </AppText>
          <AppText variant="cardTitle" color={row.strong ? colors.text : colors.textSoft} style={{ flex: 1, minWidth: 0, fontWeight: row.strong ? '700' : '500' }}>
            {row.value}
          </AppText>
        </View>
      ))}
      <AppText variant="label" muted>
        {t('bandRename.bytesOf', { bytes: check.bytes, max: check.max })}
      </AppText>
    </View>
  );

  const sheetTitle =
    step.kind === 'sending'
      ? t('bandRename.sendingTitle')
      : step.kind === 'done'
        ? t('bandRename.doneTitle', { name: step.name })
        : step.kind === 'failed'
          ? t('bandRename.failTitle')
          : t('bandRename.confirmTitle');

  const header = (
    <>
      <TopBar title={t('bandRename.title')} />
      <AppText variant="lead" soft>
        {t('bandRename.intro')}
      </AppText>
    </>
  );

  return (
    <Screen header={header} tint="neutral" testID="band-rename">
      <Card style={{ gap: spacing.sm }}>
        <AppText variant="ringLabel" muted>
          {t('bandRename.now')}
        </AppText>
        <AppText variant="title" testID="band-rename-current">
          {shownCurrent}
        </AppText>
        <AppText variant="label" muted>
          {t('bandRename.nowSource')}
        </AppText>
      </Card>

      <View style={{ gap: spacing.sm }}>
        <Field label={t('bandRename.inputLabel')} value={name} onChangeText={setName} autoCorrect={false} autoCapitalize="none" maxLength={INPUT_MAX_CHARS} error={over} testID="band-rename-input" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={t('bandRename.meter', { bytes: check.bytes, max: check.max })}
            style={{ flex: 1, flexDirection: 'row', gap: 3 }}
            testID="band-rename-meter">
            {Array.from({ length: check.max }, (_, index) => (
              <View key={index} style={{ flex: 1, height: 8, borderRadius: 2, backgroundColor: index < check.bytes ? (over ? colors.negative : colors.accent) : colors.surface3 }} />
            ))}
          </View>
          <Num size={22} color={over ? colors.negative : colors.text} testID="band-rename-count">
            {t('bandRename.counter', { bytes: check.bytes, max: check.max })}
          </Num>
        </View>
        <AppText variant="label" color={over ? colors.negative : colors.textMuted} testID="band-rename-hint">
          {hintFor(t, check)}
        </AppText>
      </View>
      <AppText variant="label" muted>
        {t('bandRename.rule', { max: check.max })}
      </AppText>
      <Button label={t('bandRename.continue')} onPress={() => setStep({ kind: 'confirm' })} disabled={!ready} testID="band-rename-button" />
      <AppText variant="label" muted>
        {t('bandRename.nothingYet')}
      </AppText>

      <Sheet visible={step.kind !== 'closed'} onClose={close} title={sheetTitle} testID="band-rename-sheet">
        {step.kind === 'confirm' ? (
          <View style={{ gap: spacing.md }} testID="rename-step-confirm">
            {fromTo}
            <AppText variant="body" soft>
              {t('bandRename.dropNote')}
            </AppText>
            <AppText variant="label" muted>
              {t('bandRename.pairNote')}
            </AppText>
            <Button label={t('bandRename.button')} icon="send" onPress={() => void send()} disabled={rename === undefined} testID="band-rename-confirm" />
            <Button label={t('common.cancel')} variant="secondary" onPress={close} testID="band-rename-cancel" />
          </View>
        ) : step.kind === 'sending' ? (
          <View style={{ gap: spacing.md }} testID="rename-step-sending">
            {fromTo}
            <View accessible accessibilityRole="progressbar" accessibilityLabel={t('bandRename.sendingTitle')} style={{ height: 6, borderRadius: radius.pill, backgroundColor: colors.surface3, overflow: 'hidden' }}>
              <View style={{ width: '45%', height: 6, borderRadius: radius.pill, backgroundColor: colors.accent }} />
            </View>
            <AppText variant="label" muted>
              {t('bandRename.sendingNote')}
            </AppText>
            <Button label={t('bandRename.button')} onPress={() => undefined} disabled testID="band-rename-sending" />
          </View>
        ) : step.kind === 'done' ? (
          <View style={{ gap: spacing.md }} testID="rename-step-done">
            <View style={{ width: 56, height: 56, borderRadius: radius.pill, backgroundColor: colors.positiveSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="check" color={colors.positive} size={28} strokeWidth={2.5} />
            </View>
            <AppText variant="body" soft testID="band-rename-done-body">
              {t('bandRename.doneBody', { time: formatClock(step.at, deviceTzOffsetS(new Date(step.at * 1000))) })}
            </AppText>
            <Button label={t('bandRename.done')} onPress={close} testID="band-rename-done" />
          </View>
        ) : step.kind === 'failed' ? (
          <View style={{ gap: spacing.md }} testID="rename-step-failed">
            <View style={{ width: 56, height: 56, borderRadius: radius.pill, backgroundColor: colors.negativeSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="alert" color={colors.negative} size={28} />
            </View>
            <AppText variant="body" soft>
              {t('bandRename.failBody', { name: shownCurrent })}
            </AppText>
            <Button label={t('bandRename.retry')} icon="sync" onPress={() => void send()} disabled={rename === undefined} testID="band-rename-retry" />
            <Button label={t('common.cancel')} variant="secondary" onPress={close} testID="band-rename-fail-cancel" />
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
