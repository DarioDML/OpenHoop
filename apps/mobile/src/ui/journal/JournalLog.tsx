import { router } from 'expo-router';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { addDays } from '@/data/derived';
import { notesForDay } from '@/data/journalNotes';
import { JOURNAL_QUESTIONS, activeQuestions, type JournalQuestion } from '@/data/journalQuestions';
import type { JournalAnswer } from '@/data/userData';
import { useT } from '@/i18n/useT';
import { formatShortDay, todayIso } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button, Segmented } from '@/ui/controls';
import { JournalNoteCard } from '@/ui/health/JournalNoteCard';
import { JournalRow } from '@/ui/health/JournalRow';
import { Icon } from '@/ui/Icon';
import { CapHeader } from '@/ui/ListGroup';
import { GradientFill } from '@/ui/Screen';
import { radius, spacing, useTheme } from '@/ui/theme';
import { useButtonAction } from '@/ui/useButtonAction';

const WINDOW_DAYS = 14;

type Draft = Record<string, JournalAnswer>;
type DayChoice = 'yesterday' | 'today' | 'earlier';

export interface JournalLogState {
  day: string;
  offset: number;
  setOffset: (update: (offset: number) => number) => void;
  questions: JournalQuestion[];
  draft: Draft;
  answer: (questionId: string, value: JournalAnswer) => void;
  answered: number;
  saved: boolean;
  saving: boolean;
  save: () => Promise<void>;
}

export function useJournalLog(): JournalLogState {
  const { userData, updateUserData } = useAppData();
  const today = todayIso(new Date());
  const [offset, setOffsetState] = useState(0);
  const day = addDays(today, -offset);
  const stored = userData.journal[day];
  const [draft, setDraft] = useState<Draft>(stored ?? {});
  const [saved, setSaved] = useState(false);
  const questions = useMemo(() => {
    const active = activeQuestions(userData.journalQuestions);
    const asked = new Set(active.map((q) => q.id));
    return [...active, ...JOURNAL_QUESTIONS.filter((q) => !asked.has(q.id) && stored?.[q.id] !== undefined)];
  }, [userData.journalQuestions, stored]);

  useEffect(() => {
    setDraft(userData.journal[day] ?? {});
    setSaved(false);
  }, [day, userData.journal]);

  const action = useButtonAction(async () => {
    const stored = await updateUserData({ journal: { ...userData.journal, [day]: draft } });
    if (stored) setSaved(true);
    return stored;
  });

  return {
    day,
    offset,
    setOffset: (update) => setOffsetState((o) => Math.min(WINDOW_DAYS, Math.max(0, update(o)))),
    questions,
    draft,
    answer: (questionId, value) => {
      setSaved(false);
      setDraft((current) => ({ ...current, [questionId]: value }));
    },
    answered: questions.filter((q) => draft[q.id] !== undefined).length,
    saved,
    saving: action.busy,
    save: action.run,
  };
}

export function JournalSaveButton({ log }: { log: JournalLogState }): ReactElement {
  const { t } = useT();
  return (
    <Button
      label={t('journal.save')}
      onPress={() => void log.save()}
      busy={log.saving}
      done={log.saved}
      disabled={log.answered === 0}
      reason={log.answered === 0 ? t('journal.saveNeedsAnswer') : null}
      testID="journal-save"
    />
  );
}

export function JournalDayPicker({ log }: { log: JournalLogState }): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { offset, setOffset } = log;
  const dayLabel = offset === 0 ? t('common.today') : offset === 1 ? t('common.yesterday') : formatShortDay(log.day, language);
  const choice: DayChoice = offset === 0 ? 'today' : offset === 1 ? 'yesterday' : 'earlier';

  const pagerButton = (direction: 'prev' | 'next') => {
    const disabled = direction === 'prev' ? offset >= WINDOW_DAYS : offset === 0;
    return (
      <Pressable
        testID={`journal-${direction}`}
        accessibilityRole="button"
        accessibilityLabel={direction === 'prev' ? t('health.hr.prevDay') : t('health.hr.nextDay')}
        disabled={disabled}
        onPress={() => setOffset((o) => (direction === 'prev' ? o + 1 : o - 1))}
        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : 1 }}>
        <Icon name={direction === 'prev' ? 'back' : 'chevronRight'} color={colors.textMuted} size={18} />
      </Pressable>
    );
  };

  return (
    <View style={{ gap: spacing.sm }}>
      <Segmented<DayChoice>
        options={[
          { value: 'yesterday', label: t('common.yesterday'), testID: 'journal-yesterday' },
          { value: 'today', label: t('common.today'), testID: 'journal-today' },
        ]}
        value={choice}
        onChange={(next) => setOffset(() => (next === 'today' ? 0 : 1))}
        testID="journal-day-switch"
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
        {pagerButton('prev')}
        <AppText variant="label" soft numeric testID="journal-day" style={{ minWidth: 96, textAlign: 'center' }}>
          {dayLabel}
        </AppText>
        {pagerButton('next')}
      </View>
    </View>
  );
}

export function JournalLog({ log }: { log: JournalLogState }): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const { journalNotes } = useAppData();
  const { day, questions, draft } = log;
  const dayNotes = useMemo(() => notesForDay(journalNotes, day), [journalNotes, day]);
  const openLog = (): void => router.push({ pathname: '/journal/log', params: { day } });

  return (
    <>
      <Pressable
        testID="journal-voice"
        accessibilityRole="button"
        accessibilityLabel={t('journal.voiceRow')}
        onPress={openLog}
        style={({ pressed }) => ({
          minHeight: 56,
          borderRadius: radius.pill,
          backgroundColor: colors.coach.surface,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          paddingLeft: 18,
          paddingRight: spacing.sm,
          paddingVertical: spacing.sm,
          opacity: pressed ? 0.85 : 1,
        })}>
        <AppText variant="body" muted style={{ flex: 1 }}>
          {t('journal.voiceRow')}
        </AppText>
        <View style={{ width: 40, height: 40, borderRadius: radius.pill, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          <GradientFill id="journal-voice-mic" from={colors.coach.from} to={colors.coach.to} angle="diagonal" />
          <Icon name="mic" color={colors.coach.on} size={20} />
        </View>
      </Pressable>

      {questions.length === 0 ? (
        <Card testID="journal-no-questions">
          <AppText variant="body" muted>
            {t('journal.noQuestions')}
          </AppText>
        </Card>
      ) : (
        <Card style={{ paddingVertical: spacing.xs, gap: 0 }} testID="journal-questions">
          {questions.map((question, index) => (
            <JournalRow key={question.id} question={question} answer={draft[question.id]} last={index === questions.length - 1} onChange={(value) => log.answer(question.id, value)} />
          ))}
        </Card>
      )}
      <Pressable
        testID="journal-customize"
        accessibilityRole="link"
        onPress={() => router.push('/journal/customize')}
        hitSlop={8}
        style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <AppText variant="link" color={colors.purple}>
          {`${t('journal.customizeLink')} →`}
        </AppText>
      </Pressable>

      <CapHeader title={t('journal.notesTitle')} />
      {dayNotes.map((note) => (
        <JournalNoteCard key={note.id} note={note} showDay={false} onPress={openLog} />
      ))}
      <Card onPress={openLog} accessibilityLabel={t('journal.addNote')} testID="journal-add-note">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Icon name="journal" color={colors.textMuted} size={20} />
          <AppText variant="body" muted style={{ flex: 1 }}>
            {t('journal.addNote')}
          </AppText>
        </View>
      </Card>
    </>
  );
}
