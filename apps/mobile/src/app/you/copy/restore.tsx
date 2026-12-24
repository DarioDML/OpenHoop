import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { REPLACE_ALL_DATA, type DataSummary, type RestoreFailure } from '@/data/backup/state';
import { daysOnlyHere } from '@/data/backup/view';
import { useAppData } from '@/data/context';
import { countKey, type TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS } from '@/lib/dates';
import { formatClock } from '@/lib/format';
import { openTab } from '@/lib/openTab';
import { AppText } from '@/ui/AppText';
import { dayMonth, localDayOf, sizeText } from '@/ui/backup/format';
import { BusyBar, FileCard, PassphraseField, ProblemCard, TodoRow } from '@/ui/backup/parts';
import { Card } from '@/ui/Card';
import { Button, CheckRow } from '@/ui/controls';
import { ProgressBar } from '@/ui/daily/bits';
import { Icon } from '@/ui/Icon';
import { ListGroup } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { spacing, useTheme } from '@/ui/theme';

const PROBLEM_TEXT: Readonly<Record<RestoreFailure, readonly [TranslationKey, TranslationKey]>> = {
  'wrong-passphrase': ['copyRestore.wrong.title', 'copyRestore.wrong.body'],
  'too-new': ['copyRestore.newer.title', 'copyRestore.newer.body'],
  damaged: ['copyRestore.damaged.title', 'copyRestore.damaged.body'],
  'not-a-backup': ['copyRestore.other.title', 'copyRestore.other.body'],
  'no-room': ['copyRestore.room.title', 'copyRestore.room.body'],
  'cannot-read': ['copyRestore.read.title', 'copyRestore.read.body'],
  'restore-failed': ['copyRestore.failed.title', 'copyRestore.failed.body'],
  'key-not-kept': ['copyRestore.keyNotKept.title', 'copyRestore.keyNotKept.body'],
  'still-unreadable': ['copyRestore.stillUnreadable.title', 'copyRestore.stillUnreadable.body'],
  'kept-full': ['copyRestore.keptFull.title', 'copyRestore.keptFull.body'],
  busy: ['copyRestore.busy.title', 'copyRestore.busy.body'],
};

function whenText(unixS: number, language: 'en' | 'nl'): string {
  return `${dayMonth(localDayOf(unixS), language)} ${formatClock(unixS, deviceTzOffsetS(new Date(unixS * 1000)))}`;
}

function CompareTable({ now, after }: { now: DataSummary | null; after: DataSummary }) {
  const { t, language } = useT();
  const day = (value: string | null): string => (value === null ? t('copyRestore.none') : dayMonth(value, language));
  const sync = (value: number | null): string => (value === null ? t('copyRestore.none') : whenText(value, language));
  const rows: readonly (readonly [TranslationKey, string, string])[] = [
    ['copyRestore.row.days', now === null ? t('copyRestore.none') : String(now.days), String(after.days)],
    ['copyRestore.row.from', day(now?.firstDay ?? null), day(after.firstDay)],
    ['copyRestore.row.to', day(now?.lastDay ?? null), day(after.lastDay)],
    ['copyRestore.row.workouts', now === null ? t('copyRestore.none') : String(now.workouts), String(after.workouts)],
    ['copyRestore.row.lastSync', sync(now?.lastSyncAt ?? null), sync(after.lastSyncAt)],
  ];
  const cell = { flex: 1, minWidth: 0 } as const;
  return (
    <ListGroup>
      <View style={{ flexDirection: 'row', gap: spacing.sm, minHeight: 44, alignItems: 'center' }}>
        <AppText variant="label" muted style={cell}>
          {t('copyRestore.col.what')}
        </AppText>
        <AppText variant="label" muted style={cell}>
          {t('copyRestore.col.now')}
        </AppText>
        <AppText variant="label" muted style={cell}>
          {t('copyRestore.col.after')}
        </AppText>
      </View>
      {rows.map(([label, before, next]) => (
        <View key={label} style={{ flexDirection: 'row', gap: spacing.sm, minHeight: 44, alignItems: 'center' }} testID={`restore-row-${label.split('.').pop() ?? ''}`}>
          <AppText variant="label" soft style={cell}>
            {t(label)}
          </AppText>
          <AppText variant="body" numeric style={cell}>
            {before}
          </AppText>
          <AppText variant="bodyStrong" numeric style={cell}>
            {next}
          </AppText>
        </View>
      ))}
    </ListGroup>
  );
}

function RestoredView() {
  const { t, language } = useT();
  const { backup, backupActions } = useAppData();
  const note = backup.restored;
  if (note === null) return null;
  const range = note.firstDay !== null && note.lastDay !== null ? { from: dayMonth(note.firstDay, language), to: dayMonth(note.lastDay, language) } : null;
  return (
    <>
      <AppText variant="h2" accessibilityRole="header" testID="restore-back">
        {t('copyRestore.back.title')}
      </AppText>
      <AppText variant="lead" soft>
        {range === null ? t('copyRestore.back.empty') : t(countKey(note.days, 'copyRestore.back.bodyOne', 'copyRestore.back.body'), { days: note.days, ...range })}
      </AppText>
      <AppText variant="cardTitle">{t('copyRestore.todo.title')}</AppText>
      <ListGroup>
        {backup.pairAgain ? <TodoRow icon="band" title={t('copyRestore.todo.pair')} body={t('copyRestore.todo.pairBody')} onPress={() => router.push('/onboarding/pair')} testID="restore-todo-pair" /> : null}
        <TodoRow icon="lock" title={t('copyRestore.todo.coach')} body={t('copyRestore.todo.coachBody')} onPress={() => router.push('/coach/settings')} testID="restore-todo-coach" />
        <TodoRow icon="link" title={t('copyRestore.todo.strava')} body={t('copyRestore.todo.stravaBody')} onPress={() => router.push('/settings/strava')} testID="restore-todo-strava" />
        <TodoRow icon="shield" title={t('copyRestore.todo.permissions')} body={t('copyRestore.todo.permissionsBody')} testID="restore-todo-permissions" />
      </ListGroup>
      <Button
        label={t('copyRestore.toToday')}
        onPress={() => {
          void backupActions.clearRestored();
          openTab('/');
        }}
        testID="restore-today"
      />
    </>
  );
}

export default function RestoreScreen() {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const checking = mode === 'check';
  const { backup, backupActions, storageProblem, days } = useAppData();
  const { restore, restoreProblem, copy } = backup.state;
  const [passphrase, setPassphrase] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [copyFirst, setCopyFirst] = useState(false);
  const holdsPassphrase = restore.kind === 'chosen' || restore.kind === 'confirm';

  useEffect(() => {
    if (!holdsPassphrase) setPassphrase('');
  }, [holdsPassphrase]);
  const title = t(checking ? 'copyRestore.checkTitle' : 'copyRestore.title');

  if (backup.restored !== null && restore.kind === 'idle') {
    return (
      <SettingsPage title={title} testID="restore-page">
        <RestoredView />
      </SettingsPage>
    );
  }

  const problem = restoreProblem === null ? null : PROBLEM_TEXT[restoreProblem];
  const problemCard =
    problem === null ? null : <ProblemCard title={problem[0]} body={problem[1]} footer={restoreProblem === 'restore-failed' || restoreProblem === 'key-not-kept' ? undefined : 'copyRestore.nothingChanged'} testID={`restore-problem-${restoreProblem ?? ''}`} />;

  if (restore.kind === 'restoring' || restore.kind === 'restarting' || restore.kind === 'restart-needed') {
    return (
      <SettingsPage title={title} testID="restore-page">
        <AppText variant="h2" accessibilityRole="header">
          {t('copyRestore.restoring.title')}
        </AppText>
        {restore.kind === 'restoring' ? (
          <>
            <AppText variant="lead" soft>
              {t('copyRestore.restoring.body')}
            </AppText>
            {restore.total > 0 ? (
              <>
                <View accessible accessibilityRole="progressbar" accessibilityLabel={t('copyRestore.restoring.title')} accessibilityValue={{ min: 0, max: restore.total, now: restore.done }}>
                  <ProgressBar fraction={restore.done / restore.total} color={colors.accent} height={10} testID="restore-progress" />
                </View>
                <AppText variant="label" muted>
                  {t('copyRestore.restoring.step', { done: restore.done, total: restore.total })}
                </AppText>
              </>
            ) : (
              <BusyBar testID="restore-busy" />
            )}
          </>
        ) : (
          <AppText variant="lead" soft testID="restore-restart">
            {t(restore.kind === 'restarting' ? 'copyRestore.restarting' : 'copyRestore.restartNeeded')}
          </AppText>
        )}
      </SettingsPage>
    );
  }

  const picking = restore.kind === 'picking';
  const file = 'file' in restore ? restore.file : null;
  const chooseButton = (
    <Button
      label={picking ? t('copyRestore.choosing') : t(file === null ? 'copyRestore.choose' : 'copyRestore.chooseOther')}
      variant={file === null ? 'primary' : 'tertiary'}
      icon={file === null ? 'download' : undefined}
      onPress={() => {
        setPassphrase('');
        setConfirmed(false);
        void backupActions.choose();
      }}
      disabled={picking || restore.kind === 'inspecting'}
      testID="restore-choose"
    />
  );

  const fileCard =
    file === null ? null : (
      <FileCard
        name={file.name}
        detail={
          restore.kind === 'confirm' && restore.contents.madeAt !== null
            ? t('copyRestore.file.made', { when: whenText(restore.contents.madeAt, language), size: sizeText(file.bytes, language) })
            : t('copyRestore.file.size', { size: sizeText(file.bytes, language) })
        }
        testID="restore-file"
      />
    );

  if (restore.kind === 'confirm') {
    const { contents, current, pairAgain } = restore;
    const encrypted = file?.kind === 'encrypted';
    const canCopyFirst = storageProblem === null && current !== null && current.days > 0;
    const copyReady = copy.kind === 'made' && copy.saved;
    const waitingForCopy = copyFirst && !copyReady;
    const needsTyping = encrypted && passphrase === '';
    const lost = daysOnlyHere(
      days.map((record) => record.day),
      contents.lastDay,
    );
    const footer = checking ? (
      <Button
        label={t('copyRestore.done')}
        onPress={() => {
          backupActions.cancelRestore();
          router.back();
        }}
        testID="restore-done"
      />
    ) : (
      <Button
        label={t('copyRestore.go')}
        variant="danger"
        onPress={() => void backupActions.restore(encrypted ? passphrase : null, REPLACE_ALL_DATA)}
        disabled={!confirmed || waitingForCopy || copy.kind === 'making' || needsTyping}
        reason={waitingForCopy || copy.kind === 'making' ? t('copyRestore.needsCopy') : needsTyping ? t('copyRestore.needsPassphrase') : !confirmed ? t('copyRestore.needsConfirm') : null}
        testID="restore-go"
      />
    );
    return (
      <SettingsPage title={title} footer={footer} testID="restore-page">
        {fileCard}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }} testID="restore-opens">
          <Icon name="check" size={18} color={colors.positive} />
          <AppText variant="bodyStrong" color={colors.positive}>
            {t(checking ? 'copyRestore.checked' : 'copyRestore.opens')}
          </AppText>
        </View>
        {problemCard}
        {restoreProblem === 'kept-full' ? (
          <Button label={t('copyRestore.keptFull.open')} variant="secondary" onPress={() => router.push('/you/backup')} testID="restore-kept-full-open" />
        ) : null}
        <AppText variant="cardTitle">{t('copyRestore.changes')}</AppText>
        <CompareTable now={current} after={contents} />
        {checking ? null : (
          <>
            <Card tone="warning" style={{ gap: spacing.sm }} testID="restore-warn">
              <AppText variant="bodyStrong" color={colors.warning}>
                {t('copyRestore.warn.title')}
              </AppText>
              {current === null ? (
                <AppText variant="body" testID="restore-warn-unreadable">
                  {t('copyRestore.warn.unreadable')}
                </AppText>
              ) : (
                <>
                  <AppText variant="body">{t(countKey(current.days, 'copyRestore.warn.bodyOne', 'copyRestore.warn.body'), { count: current.days })}</AppText>
                  <AppText variant="body" testID="restore-warn-lost">
                    {lost === 0 ? t('copyRestore.warn.lostNone') : t(countKey(lost, 'copyRestore.warn.lostOne', 'copyRestore.warn.lost'), { count: lost })}
                  </AppText>
                </>
              )}
              {pairAgain ? <AppText variant="body">{t('copyRestore.warn.pairAgain')}</AppText> : null}
            </Card>
            {canCopyFirst ? <CheckRow label={t('copyRestore.copyFirst')} subtitle={t('copyRestore.copyFirstBody')} checked={copyFirst} onChange={setCopyFirst} testID="restore-copy-first" /> : null}
            {copyFirst && copyReady ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }} testID="restore-copy-done">
                <Icon name="check" size={18} color={colors.positive} />
                <AppText variant="body" color={colors.positive} style={{ flex: 1, minWidth: 0 }}>
                  {t('copyRestore.copyFirst.done')}
                </AppText>
              </View>
            ) : null}
            {copyFirst && !copyReady ? (
              <Button
                label={t(copy.kind === 'made' ? 'copyRestore.copyFirst.save' : 'copyRestore.copyFirst.make')}
                variant="secondary"
                onPress={() => router.push({ pathname: '/you/copy/new', params: { then: 'restore' } })}
                testID="restore-copy-make"
              />
            ) : null}
            {encrypted ? <PassphraseField label={t('copyRestore.passphrase')} value={passphrase} onChange={setPassphrase} testID="restore-passphrase" /> : null}
            <CheckRow label={t('copyRestore.confirm')} checked={confirmed} onChange={setConfirmed} testID="restore-confirm" />
          </>
        )}
        {chooseButton}
      </SettingsPage>
    );
  }

  const needsPassphrase = restore.kind === 'chosen' && restore.needsPassphrase;
  const footer =
    restore.kind === 'chosen' || restore.kind === 'inspecting' ? (
      <Button
        label={restore.kind === 'inspecting' ? t('copyRestore.opening') : restoreProblem === 'wrong-passphrase' ? t('copyRestore.tryAgain') : t('copyRestore.open')}
        onPress={() => void backupActions.inspect(needsPassphrase ? passphrase : null)}
        disabled={restore.kind === 'inspecting' || (needsPassphrase && passphrase === '')}
        testID="restore-open"
      />
    ) : undefined;

  return (
    <SettingsPage title={title} footer={footer} testID="restore-page">
      {file === null ? (
        <AppText variant="lead" soft>
          {t('copyRestore.lead')}
        </AppText>
      ) : (
        fileCard
      )}
      {needsPassphrase ? <PassphraseField label={t('copyRestore.passphrase')} value={passphrase} onChange={setPassphrase} testID="restore-passphrase" /> : null}
      {problemCard}
      {chooseButton}
    </SettingsPage>
  );
}
