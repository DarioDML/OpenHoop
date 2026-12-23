import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { MIN_PASSPHRASE, newPassphraseProblem, passphraseProblem, passphraseStrength } from '@/data/backup/passphrase';
import { useAppData } from '@/data/context';
import { countKey, type TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { BusyBar, FileCard, PassphraseField, StrengthMeter } from '@/ui/backup/parts';
import { sizeText } from '@/ui/backup/format';
import { Button, CheckRow } from '@/ui/controls';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { spacing, useTheme } from '@/ui/theme';

function strengthKey(level: number): TranslationKey {
  return level >= 4 ? 'make.strength.4' : level === 3 ? 'make.strength.3' : 'make.strength.2';
}

export default function MakeCopyScreen() {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { backup, backupActions } = useAppData();
  const { then } = useLocalSearchParams<{ then?: string }>();
  const forRestore = then === 'restore';
  const { copy, copyProblem } = backup.state;
  const [passphrase, setPassphrase] = useState('');
  const [repeated, setRepeated] = useState('');
  const [stored, setStored] = useState(false);

  const make = async (): Promise<void> => {
    const first = passphrase;
    const second = repeated;
    setPassphrase('');
    setRepeated('');
    setStored(false);
    await backupActions.make(first, second);
  };

  if (copy.kind === 'making') {
    return (
      <SettingsPage title={t('make.title')} testID="make-copy">
        <AppText variant="h2" accessibilityRole="header">
          {t('make.making.title')}
        </AppText>
        <AppText variant="lead" soft>
          {t('make.making.body')}
        </AppText>
        <BusyBar testID="make-busy" />
        {copy.days > 0 ? (
          <AppText variant="label" muted testID="make-days">
            {t(countKey(copy.days, 'make.making.daysOne', 'make.making.days'), { count: copy.days })}
          </AppText>
        ) : null}
      </SettingsPage>
    );
  }

  if (copy.kind === 'made') {
    const { file } = copy;
    const size = sizeText(file.bytes, language);
    return (
      <SettingsPage title={t('make.title')} testID="make-copy">
        <AppText variant="h2" accessibilityRole="header">
          {t('make.ready.title')}
        </AppText>
        <FileCard
          name={file.name}
          detail={t(countKey(file.contents.days, 'make.ready.metaOne', 'make.ready.meta'), { days: file.contents.days, size })}
          testID="make-file"
        />
        <AppText variant="body" soft testID="make-ready-text">
          {t(copy.saved ? 'make.ready.saved' : copy.shared ? 'make.ready.shared' : 'make.ready.body')}
        </AppText>
        {forRestore && copy.saved ? <Button label={t('make.backToRestore')} onPress={() => router.back()} testID="make-back-restore" /> : null}
        {copyProblem === null ? null : (
          <AppText variant="label" color={colors.warning} testID="make-problem">
            {t(`make.problem.${copyProblem}`)}
          </AppText>
        )}
        <View style={{ gap: spacing.sm }}>
          <Button label={t('make.save')} icon="download" onPress={() => void backupActions.save()} testID="make-save" />
          <Button label={t('make.share')} icon="share" variant="secondary" onPress={() => void backupActions.share()} testID="make-share" />
          <AppText variant="label" muted>
            {t('make.shareNote')}
          </AppText>
          <Button label={t('make.remove')} variant="tertiary" onPress={() => backupActions.discardCopy()} testID="make-remove" />
        </View>
      </SettingsPage>
    );
  }

  const problem = passphrase === '' ? null : passphraseProblem(passphrase);
  const mismatch = repeated !== '' && newPassphraseProblem(passphrase, repeated) === 'different';
  const level = passphraseStrength(passphrase);
  const typed = newPassphraseProblem(passphrase, repeated) === null;
  const footer = (
    <Button label={t('make.go')} onPress={() => void make()} disabled={!typed || !stored} reason={!typed ? t('make.needsPassphrase', { min: MIN_PASSPHRASE }) : !stored ? t('make.needsStored') : null} testID="make-go" />
  );

  return (
    <SettingsPage title={t('make.title')} footer={footer} testID="make-copy">
      <AppText variant="h2" accessibilityRole="header">
        {t('make.pick.title')}
      </AppText>
      <AppText variant="lead" soft>
        {t('make.pick.body')}
      </AppText>
      {copyProblem === null ? null : (
        <AppText variant="body" color={colors.warning} testID="make-problem">
          {t(`make.problem.${copyProblem}`)}
        </AppText>
      )}
      <PassphraseField label={t('make.field')} value={passphrase} onChange={setPassphrase} error={problem !== null} hint={problem === null ? undefined : t(`make.problem.${problem}`)} testID="make-passphrase" />
      {passphrase !== '' && problem === null ? <StrengthMeter level={level} text={t(strengthKey(level))} /> : null}
      <PassphraseField label={t('make.again')} value={repeated} onChange={setRepeated} error={mismatch} hint={mismatch ? t('make.problem.different') : undefined} testID="make-repeat" />
      <CheckRow label={t('make.stored')} checked={stored} onChange={setStored} testID="make-stored" />
    </SettingsPage>
  );
}
