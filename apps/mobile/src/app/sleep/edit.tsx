import { useLocalSearchParams } from 'expo-router';
import { useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { formatLongDay, formatMinutes, indexOfDay, isDayString, singleParam } from '@/data/dailyDerived';
import { draftTimes, editableSleeps, parseClock, roleSwapPartner, sleepLine, sleepRoleAction, type EditableSleep, type SleepRoleAction, type SleepRoleUndo } from '@/data/sleepEditForm';
import type { SleepEditOutcome } from '@/data/types';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatClock, formatDuration } from '@/lib/format';
import { refused } from '@/lib/refusal';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Button, Field } from '@/ui/controls';
import { Divider, NoDataPage, Page } from '@/ui/daily/bits';
import { GuideTarget, useGuideDay, useGuideSignal } from '@/ui/guide/GuideProvider';
import { sleepRemovalSignal } from '@/ui/guide/guides';
import { Icon, type IconName } from '@/ui/Icon';
import { SleepAsideCard } from '@/ui/setAside/SleepAsideCard';
import { SetAsideTag } from '@/ui/setAside/SetAsideTag';
import { Sheet } from '@/ui/Sheet';
import { Snackbar } from '@/ui/Snackbar';
import { DaySleepLine } from '@/ui/sleep/DaySleepLine';
import { Timeline24, timelineWindow } from '@/ui/sleep/Timeline24';
import { darkColors, radius, spacing, useTheme } from '@/ui/theme';

const HOUR_S = 3_600;
const NEW_NAP = 'new';
const NAP_START = '14:00';
const NAP_END = '14:30';

type Mode = 'edit' | 'nap';
type Problem = Exclude<SleepEditOutcome, 'saved'> | 'invalid-time';

interface Draft {
  key: string;
  start: string;
  end: string;
}

interface RoleChange {
  action: SleepRoleAction;
  start: string;
  undo: SleepRoleUndo;
}

function problemKey(problem: Problem, manual: boolean): TranslationKey {
  if (problem === 'too-long') return manual ? 'sleepx.problem.too-long-nap' : 'sleepx.problem.too-long-night';
  return `sleepx.problem.${problem}`;
}

export default function EditSleepScreen() {
  const params = useLocalSearchParams<{ day?: string | string[] }>();
  const { days, sleepEdits, sleepEditLimits, saveSleepEdit, deleteSleepEdit, removeDetectedSleep, setSleepRole, undoSleepRole } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const requested = singleParam(params.day);
  const [selected, setSelected] = useState<string | null>(requested === null ? (days[days.length - 1]?.day ?? null) : isDayString(requested) ? requested : null);
  const index = selected === null ? -1 : indexOfDay(days, selected);
  const [mode, setMode] = useState<Mode>('edit');
  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [status, setStatus] = useState<TranslationKey | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [change, setChange] = useState<RoleChange | null>(null);
  const [options, setOptions] = useState<string | null>(null);
  const signal = useGuideSignal();
  useGuideDay('/sleep/edit', selected);
  const [busy, setBusy] = useState(false);

  const day = days[index];
  if (!day) {
    return <NoDataPage title={t('sleepx.edit')} body={requested !== null && !isDayString(requested) ? t('daily.invalidDay') : t('sleepx.noNight')} />;
  }
  const tz = day.tzOffsetS;
  const dayName = formatLongDay(day.day, language);
  const items = editableSleeps(day, sleepEdits);
  const clock = (epochS: number): string => formatClock(epochS, tz);
  const night = items.find((i) => i.kind === 'night' && !i.removed) ?? items.find((i) => i.removed) ?? null;
  const current: EditableSleep | null = mode === 'nap' ? null : (items.find((i) => i.key === picked) ?? night);
  const key = mode === 'nap' ? NEW_NAP : (current?.key ?? null);
  const startText = draft !== null && draft.key === key ? draft.start : current === null ? NAP_START : clock(current.onset);
  const endText = draft !== null && draft.key === key ? draft.end : current === null ? NAP_END : clock(current.offset);
  const manual = current === null || current.source === 'manual';
  const label = (item: EditableSleep | null): string => (item === null ? t('sleepx.editNewNap') : item.kind === 'night' ? t('sleepx.editNight') : t('sleepx.editNap'));
  const optionsFor = options === null ? null : (items.find((i) => i.key === options) ?? null);
  const line = sleepLine(items, tz);
  const lineLabel =
    line === null
      ? ''
      : t('editSleep.lineLabel', {
          list: items
            .filter((i) => !i.removed)
            .map((i) => t('editSleep.lineRange', { start: clock(i.onset), end: clock(i.offset) }))
            .join(', '),
        });

  const reset = (): void => {
    setDraft(null);
    setProblem(null);
    setConfirming(false);
  };

  const showStatus = (next: TranslationKey | null, nextChange: RoleChange | null = null): void => {
    setStatus(next);
    setChange(nextChange);
  };

  const edit = (patch: Partial<Pick<Draft, 'start' | 'end'>>): void => {
    if (key === null) return;
    setDraft({ key, start: patch.start ?? startText, end: patch.end ?? endText });
    signal('sleepEdit.changed');
    setProblem(null);
    showStatus(null);
  };

  const addNap = (): void => {
    setMode('nap');
    setPicked(null);
    showStatus(null);
    reset();
  };

  const pick = (item: EditableSleep): void => {
    if (item.kind === 'nap' && !item.removed) signal('sleepEdit.napPicked');
    setMode('edit');
    setPicked(item.key);
    showStatus(null);
    reset();
  };

  const moveDay = (delta: number): void => {
    const next = days[Math.min(days.length - 1, Math.max(0, index + delta))];
    if (next !== undefined) setSelected(next.day);
    setPicked(null);
    setMode('edit');
    showStatus(null);
    reset();
  };

  const save = async (): Promise<void> => {
    if (busy || key === null) return;
    const result = draftTimes(current, day.day, tz, startText, endText);
    if (!result.ok) {
      refused();
      setProblem(result.problem);
      return;
    }
    setBusy(true);
    const outcome = await saveSleepEdit({
      id: current?.editId ?? null,
      targetOnset: current === null ? null : current.targetOnset,
      targetOffset: current === null ? null : current.targetOffset,
      onset: result.onset,
      offset: result.offset,
      replaces: current === null ? null : { onset: current.onset, offset: current.offset },
    });
    setBusy(false);
    if (outcome === 'saved') {
      reset();
      setPicked(null);
      if (mode === 'nap') setMode('edit');
      showStatus('sleepx.editSaved');
      signal('sleepEdit.saved');
    } else {
      setProblem(outcome);
    }
  };

  const remove = async (item: EditableSleep): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const done = item.editId === null ? await removeDetectedSleep(item) : await deleteSleepEdit(item.editId);
    setBusy(false);
    if (done) {
      const removal = sleepRemovalSignal(item);
      if (removal !== null) signal(removal);
      reset();
      setPicked(null);
      showStatus(item.removed ? 'editSleep.restoredStatus' : item.editId === null ? 'editSleep.deletedStatus' : item.source === 'manual' ? 'sleepx.editDeleted' : 'sleepx.editRestored');
    } else {
      setConfirming(false);
      setProblem('error');
    }
  };

  const changeRole = async (item: EditableSleep): Promise<void> => {
    const action = sleepRoleAction(item, tz);
    setOptions(null);
    if (busy || action === null) return;
    setBusy(true);
    const done = await setSleepRole(item, action);
    setBusy(false);
    if (done === null) {
      setProblem('error');
      return;
    }
    reset();
    setPicked(null);
    setMode('edit');
    showStatus(null, { action, start: clock(item.onset), undo: done });
  };

  const undoRole = async (): Promise<void> => {
    if (busy || change === null) return;
    setBusy(true);
    const done = await undoSleepRole(change.undo);
    setBusy(false);
    if (done) {
      reset();
      setPicked(null);
      showStatus('editSleep.undoneStatus');
    } else {
      showStatus(null);
      setProblem('error');
    }
  };

  const fromSheet = (item: EditableSleep, then: () => void): void => {
    setOptions(null);
    pick(item);
    then();
  };

  const sourceChip = (item: EditableSleep) =>
    item.aside ? (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }} testID="edit-aside-chips">
        <SetAsideTag label={t('setAside.tag')} />
        <Chip
          label={item.source === 'detected' ? t('sleepx.editDetected', { start: clock(item.onset), end: clock(item.offset) }) : t(item.source === 'manual' ? 'sleepx.sourceManual' : 'sleepx.sourceEdited')}
          small
        />
      </View>
    ) : item.removed ? (
      <Chip label={t('editSleep.removedChip')} tone="warning" small />
    ) : item.source === 'detected' ? null : (
      <Chip label={item.source === 'manual' ? t('sleepx.sourceManual') : t('sleepx.sourceEdited')} tone="info" small />
    );

  const dayStep = (delta: number, accessibility: string, disabled: boolean) => (
    <Pressable
      testID={delta < 0 ? 'edit-prev-day' : 'edit-next-day'}
      accessibilityRole="button"
      accessibilityLabel={accessibility}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => moveDay(delta)}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}>
      <Icon name={delta < 0 ? 'back' : 'chevronRight'} color={colors.textMuted} size={20} strokeWidth={2} />
    </Pressable>
  );

  const editedTarget =
    current !== null && current.source === 'edited' && current.targetOnset !== null && current.targetOffset !== null
      ? t('sleepx.editDetected', { start: clock(current.targetOnset), end: clock(current.targetOffset) })
      : undefined;
  const startMin = parseClock(startText);
  const endMin = parseClock(endText);
  const showEditor = mode === 'nap' || (current !== null && !current.removed);
  const removedNight = current !== null && current.removed ? current : null;
  const nightNow = items.find((i) => i.kind === 'night' && !i.removed) ?? null;

  return (
    <Page
      title={t('sleepx.edit')}
      tint="sleep"
      testID="sleep-edit"
      footer={
        change !== null ? (
          <Snackbar
            testID="edit-role-snackbar"
            message={t(change.action === 'promote' ? 'editSleep.snackPromoted' : 'editSleep.snackDemoted', { start: change.start })}
            actionLabel={t('editSleep.undo')}
            disabled={busy}
            onAction={() => void undoRole()}
          />
        ) : undefined
      }
      hero={
        <View style={{ gap: spacing.lg }}>
          <AppText variant="lead" soft testID="edit-intro">
            {t('sleepx.editIntro')}
          </AppText>
        </View>
      }>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {dayStep(-1, t('sleepx.editPrevDay'), index <= 0)}
        <AppText variant="cardTitle" style={{ flex: 1, textAlign: 'center' }} testID="edit-day">
          {dayName}
        </AppText>
        {dayStep(1, t('sleepx.editNextDay'), index >= days.length - 1)}
      </View>

      {line !== null ? <DaySleepLine line={line} tzOffsetS={tz} label={lineLabel} testID="edit-day-line" /> : null}

      {status !== null ? (
        <AppText variant="label" color={colors.positive} testID="edit-status" accessibilityLiveRegion="polite">
          {t(status)}
        </AppText>
      ) : null}

      {items.length > 0 ? (
        <View style={{ gap: spacing.md }}>
          <AppText variant="label" muted style={{ fontWeight: '600', marginTop: spacing.sm }}>
            {t('editSleep.otherSleeps')}
          </AppText>
          <GuideTarget id="sleepEdit.list">
            <Card style={{ gap: 0, paddingVertical: spacing.xs }} testID="edit-list">
              {items.map((item, i) => (
                <View key={item.key}>
                  {i > 0 ? <Divider /> : null}
                  <SleepRow
                    item={item}
                    tzOffsetS={tz}
                    selected={mode === 'edit' && current?.key === item.key}
                    kindLabel={label(item)}
                    source={sourceChip(item)}
                    onPress={() => pick(item)}
                    onMore={() => setOptions(item.key)}
                  />
                </View>
              ))}
            </Card>
          </GuideTarget>
        </View>
      ) : null}

      {change !== null ? (
        <Card testID="edit-worked-out" style={{ gap: spacing.sm }}>
          <AppText variant="bodyStrong">{t('editSleep.workedOutTitle')}</AppText>
          <AppText variant="label" soft>
            {nightNow === null ? t('editSleep.workedOutNone', { day: dayName }) : t('editSleep.workedOutUses', { day: dayName, start: clock(nightNow.onset) })}
          </AppText>
          <AppText variant="label" muted>
            {t('editSleep.workedOutKeep')}
          </AppText>
        </Card>
      ) : null}

      {current !== null && current.aside ? <SleepAsideCard sleep={current} index={index} tzOffsetS={tz} /> : null}

      {showEditor ? (
        <View style={{ gap: spacing.md }} testID="edit-form">
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: spacing.sm }}>
            <AppText variant="label" muted style={{ fontWeight: '600', flexShrink: 1 }}>
              {mode === 'nap' ? label(null) : t('editSleep.timesOf', { sleep: label(current) })}
            </AppText>
          </View>
          <Timeline24
            testID="edit-timeline"
            start={startMin}
            end={endMin}
            windowStart={timelineWindow(parseClock(current === null ? NAP_START : clock(current.onset)) ?? 0, startMin, endMin)}
            onChange={(start, end) => edit({ start: formatMinutes(start), end: formatMinutes(end) })}
            label={t('editSleep.timelineLabel', { start: startText, end: endText })}
            startLabel={t('editSleep.dragStart')}
            endLabel={t('editSleep.dragEnd')}
          />
          {editedTarget !== undefined ? (
            <AppText variant="label" muted testID="edit-detected">
              {editedTarget}
            </AppText>
          ) : null}
          <GuideTarget id="sleepEdit.times" style={{ flexDirection: 'row', gap: spacing.md }}>
            <View style={{ flex: 1 }}>
              <Field testID="edit-start" label={t('sleepx.editStart')} value={startText} onChangeText={(start) => edit({ start })} placeholder="23:15" keyboardType="numbers-and-punctuation" maxLength={5} />
            </View>
            <View style={{ flex: 1 }}>
              <Field testID="edit-end" label={t('sleepx.editEnd')} value={endText} onChangeText={(end) => edit({ end })} placeholder="07:00" keyboardType="numbers-and-punctuation" maxLength={5} />
            </View>
          </GuideTarget>
          <AppText variant="caption" muted>
            {t('sleepx.editTimeHint')}
          </AppText>
          {problem !== null ? (
            <AppText variant="label" color={colors.negative} testID="edit-problem" accessibilityLiveRegion="polite">
              {t(problemKey(problem, manual), { hours: (manual ? sleepEditLimits.napMaxS : sleepEditLimits.sleepMaxS) / HOUR_S })}
            </AppText>
          ) : null}
        </View>
      ) : removedNight !== null ? (
        <Card testID="edit-removed" style={{ gap: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
            <AppText variant="cardTitle">{t('editSleep.removedTitle')}</AppText>
            {sourceChip(removedNight)}
          </View>
          <AppText variant="label" muted>
            {t('editSleep.removedBody', { start: clock(removedNight.onset), end: clock(removedNight.offset) })}
          </AppText>
          <Button testID="edit-restore-removed" label={t('editSleep.restore')} variant="soft" icon="sync" disabled={busy} onPress={() => void remove(removedNight)} />
        </Card>
      ) : (
        <Card testID="edit-none">
          <AppText variant="body" muted>
            {t('editSleep.noNight')}
          </AppText>
        </Card>
      )}

      {problem === 'error' && !showEditor ? (
        <AppText variant="label" color={colors.negative} testID="edit-problem" accessibilityLiveRegion="polite">
          {t('sleepx.problem.error')}
        </AppText>
      ) : null}

      {showEditor ? (
        <View style={{ gap: spacing.md }}>
          <GuideTarget id="sleepEdit.save">
            <Button testID="edit-save" label={t('common.save')} disabled={busy} onPress={() => void save()} />
          </GuideTarget>
          {(draft !== null && draft.key === key) || mode === 'nap' ? (
            <Button
              testID="edit-cancel"
              label={t('common.cancel')}
              variant="tertiary"
              disabled={busy}
              onPress={() => {
                reset();
                setMode('edit');
              }}
            />
          ) : null}
          {current !== null && !confirming ? (
            <GuideTarget id="sleepEdit.delete">
              <Button
                testID="edit-revert"
                label={current.source === 'edited' ? t('sleepx.editRestore') : t('editSleep.delete')}
                variant="danger"
                icon={current.source === 'edited' ? 'sync' : 'trash'}
                disabled={busy}
                onPress={() => {
                  setConfirming(true);
                  signal('sleepEdit.deleteAsked');
                }}
              />
            </GuideTarget>
          ) : null}
          {current !== null && confirming ? (
            <Card tone="danger" testID="edit-delete-confirm-card" style={{ gap: spacing.md }}>
              <AppText variant="bodyStrong">{current.source === 'edited' ? t('sleepx.editRestore') : t('editSleep.deleteTitle')}</AppText>
              <AppText variant="label" muted testID="edit-delete-body">
                {current.source === 'manual' ? t('editSleep.deleteNapBody') : current.source === 'edited' ? t('editSleep.deleteEditedBody') : t('editSleep.deleteDetectedBody')}
              </AppText>
              <GuideTarget id="sleepEdit.deleteConfirm">
                <Button testID="edit-delete-confirm" label={current.source === 'edited' ? t('sleepx.editRestore') : t('editSleep.delete')} variant="danger" disabled={busy} onPress={() => void remove(current)} />
              </GuideTarget>
              <Button testID="edit-delete-cancel" label={t('common.cancel')} variant="tertiary" disabled={busy} onPress={() => setConfirming(false)} />
            </Card>
          ) : null}
        </View>
      ) : null}

      {mode !== 'nap' ? <Button testID="edit-add-nap" label={t('editSleep.modeNap')} icon="plus" variant="soft" disabled={busy} onPress={addNap} /> : null}

      <View accessibilityRole="summary" style={{ flexDirection: 'row', gap: spacing.md, padding: 14, borderRadius: radius.md, backgroundColor: colors.surfaceAlt }} testID="edit-recalc">
        <Icon name="sync" color={colors.textSoft} size={18} />
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="bodyStrong" color={colors.textSoft}>
            {t('editSleep.recalcTitle')}
          </AppText>
          <AppText variant="label" color={colors.textSoft}>
            {`${t('sleepx.editRecalc')} ${t('sleepx.editPhysio')}`}
          </AppText>
        </View>
      </View>

      {optionsFor !== null ? (
        <SleepOptionsSheet
          item={optionsFor}
          items={items}
          tzOffsetS={tz}
          dayName={dayName}
          busy={busy}
          onClose={() => setOptions(null)}
          onRole={() => void changeRole(optionsFor)}
          onTimes={() => fromSheet(optionsFor, () => undefined)}
          onDelete={() => {
            if (optionsFor.removed) {
              setOptions(null);
              void remove(optionsFor);
              return;
            }
            fromSheet(optionsFor, () => {
              setConfirming(true);
              signal('sleepEdit.deleteAsked');
            });
          }}
        />
      ) : null}
    </Page>
  );
}

interface RowProps {
  item: EditableSleep;
  tzOffsetS: number;
  selected: boolean;
  kindLabel: string;
  source: ReactElement | null;
  onPress: () => void;
  onMore: () => void;
}

function SleepRow({ item, tzOffsetS, selected, kindLabel, source, onPress, onMore }: RowProps): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const range = `${formatClock(item.onset, tzOffsetS)} – ${formatClock(item.offset, tzOffsetS)}`;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 76 }}>
      <Pressable
        testID={`edit-item-${item.key}`}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`${kindLabel}, ${t('sleepx.editRange', { start: formatClock(item.onset, tzOffsetS), end: formatClock(item.offset, tzOffsetS), asleep: formatDuration(t, item.asleepS) })}`}
        onPress={onPress}
        style={{ flex: 1, minWidth: 0, gap: 4, paddingVertical: spacing.md }}>
        <AppText variant="body" style={{ fontWeight: '500' }}>
          {range}
        </AppText>
        <AppText variant="label" muted>
          {t('editSleep.asleep', { duration: formatDuration(t, item.asleepS) })}
        </AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 2 }}>
          {item.removed ? null : <RoleChip main={item.kind === 'night'} testID={`edit-role-${item.key}`} />}
          {source}
        </View>
      </Pressable>
      <Pressable
        testID={`edit-more-${item.key}`}
        accessibilityRole="button"
        accessibilityLabel={t('editSleep.more', { start: formatClock(item.onset, tzOffsetS) })}
        onPress={onMore}
        style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="dots" color={colors.text} size={20} strokeWidth={3} />
      </Pressable>
    </View>
  );
}

function RoleChip({ main, testID }: { main: boolean; testID?: string }): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <View
      testID={testID}
      style={{
        alignSelf: 'flex-start',
        paddingHorizontal: 10,
        paddingVertical: main ? 3 : 1.5,
        borderRadius: radius.pill,
        backgroundColor: main ? colors.metric.sleep : colors.surfaceAlt,
        borderWidth: main ? 0 : 1.5,
        borderStyle: 'dashed',
        borderColor: colors.textSoft,
      }}>
      <AppText variant="caption" color={main ? darkColors.background : colors.textSoft} style={{ fontWeight: '600' }}>
        {t(main ? 'editSleep.roleMainChip' : 'editSleep.roleNapChip')}
      </AppText>
    </View>
  );
}

interface SheetProps {
  item: EditableSleep;
  items: readonly EditableSleep[];
  tzOffsetS: number;
  dayName: string;
  busy: boolean;
  onClose: () => void;
  onRole: () => void;
  onTimes: () => void;
  onDelete: () => void;
}

function SleepOptionsSheet({ item, items, tzOffsetS, dayName, busy, onClose, onRole, onTimes, onDelete }: SheetProps): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const clock = (epochS: number): string => formatClock(epochS, tzOffsetS);
  const action = sleepRoleAction(item, tzOffsetS);
  const partner = action === null ? null : roleSwapPartner(items, item, action, tzOffsetS);
  const roleBody =
    action === 'promote'
      ? [t('editSleep.promoteEffect', { day: dayName }), partner === null ? null : t('editSleep.promoteOther', { start: clock(partner.onset) })].filter((s): s is string => s !== null).join(' ')
      : partner === null
        ? t('editSleep.demoteNone', { day: dayName })
        : t('editSleep.demoteOther', { start: clock(partner.onset) });
  const now = item.removed ? 'editSleep.nowRemoved' : item.kind === 'night' ? 'editSleep.nowMain' : 'editSleep.nowNap';
  return (
    <Sheet visible onClose={onClose} title={t('editSleep.sheetTitle', { start: clock(item.onset), end: clock(item.offset) })} subtitle={t(now)} testID="edit-options">
      <View>
        {action !== null ? (
          <OptionRow
            testID="edit-role-change"
            icon={action === 'promote' ? 'moon' : 'sun'}
            iconColor={action === 'promote' ? colors.metric.sleep : colors.gold}
            title={t(action === 'promote' ? 'editSleep.promote' : 'editSleep.demote')}
            body={roleBody}
            disabled={busy}
            onPress={onRole}
            divider
          />
        ) : null}
        {item.removed ? null : <OptionRow testID="edit-option-times" icon="edit" iconColor={colors.textMuted} title={t('editSleep.changeTimes')} disabled={busy} onPress={onTimes} divider />}
        <OptionRow
          testID="edit-option-delete"
          icon={item.removed || item.source === 'edited' ? 'sync' : 'trash'}
          iconColor={item.removed || item.source === 'edited' ? colors.textMuted : colors.negative}
          title={item.removed ? t('editSleep.restore') : item.source === 'edited' ? t('sleepx.editRestore') : t('editSleep.delete')}
          destructive={!item.removed && item.source !== 'edited'}
          disabled={busy}
          onPress={onDelete}
        />
      </View>
    </Sheet>
  );
}

interface OptionProps {
  testID: string;
  icon: IconName;
  iconColor: string;
  title: string;
  body?: string;
  destructive?: boolean;
  disabled: boolean;
  divider?: boolean;
  onPress: () => void;
}

function OptionRow({ testID, icon, iconColor, title, body, destructive = false, disabled, divider = false, onPress }: OptionProps): ReactElement {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: body === undefined ? 'center' : 'flex-start',
        gap: 14,
        minHeight: 56,
        paddingVertical: body === undefined ? spacing.sm : 14,
        borderBottomWidth: divider ? 1 : 0,
        borderBottomColor: colors.border,
        opacity: disabled ? 0.5 : 1,
      }}>
      <View style={{ marginTop: body === undefined ? 0 : 2 }}>
        <Icon name={icon} color={iconColor} size={22} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <AppText variant="body" color={destructive ? colors.negative : undefined} style={{ fontWeight: body === undefined ? '500' : '600' }}>
          {title}
        </AppText>
        {body === undefined ? null : (
          <AppText variant="label" muted>
            {body}
          </AppText>
        )}
      </View>
    </Pressable>
  );
}
