import type { CoachMemoryNote } from '@openhoop/core';
import { COACH_MEMORY_LIMITS } from '@openhoop/core/coach-memory-kinds';
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { useCoach } from '@/coach/CoachContext';
import { MEMORY_NOTE_LENGTH, kindFull } from '@/coach/controller';
import { ALL_GROUPS, MEMORY_SECTIONS, PROFILE_GROUPS, categoryOfGroup, groupLabel, groupOf, kindOfGroup, notesNewestFirst, type MemoryGroup, type MemorySection } from '@/coach/memoryGroups';
import { memoryKey, withMemoryCategory, withoutMemoryCategories } from '@/coach/prefs';
import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { refused } from '@/lib/refusal';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { MemoryForm, MemoryRow, fullText, validNote } from '@/ui/coach/memoryParts';
import { ErrorCard } from '@/ui/coach/parts';
import { Button, Toggle } from '@/ui/controls';
import { HealthPage } from '@/ui/health/HealthPage';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { spacing, useTheme } from '@/ui/theme';

interface Adding {
  section: MemorySection;
  group: MemoryGroup;
  text: string;
  invalid: boolean;
}

interface Editing {
  id: number;
  group: MemoryGroup;
  text: string;
}

const FIRST_GROUP: Readonly<Record<MemorySection, MemoryGroup>> = { profile: 'injuries', correction: 'correction', note: 'note' };

export default function CoachMemoryScreen() {
  const { t } = useT();
  const { colors } = useTheme();
  const { userData, updateUserData } = useAppData();
  const { state, controller } = useCoach();
  const [adding, setAdding] = useState<Adding | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const prefs = userData.coach;
  const memoryOn = prefs.memory;

  const openAdd = (section: MemorySection): void => {
    setEditing(null);
    setAdding({ section, group: FIRST_GROUP[section], text: '', invalid: false });
  };

  const add = async (): Promise<void> => {
    if (adding === null) return;
    const kind = kindOfGroup(adding.group);
    if (kindFull(state.memory, kind)) {
      refused();
      return;
    }
    if (!validNote(adding.text)) {
      refused();
      setAdding({ ...adding, invalid: true });
      return;
    }
    const note = await controller.addMemoryNote(adding.text, kind);
    if (note === null) return;
    const category = categoryOfGroup(adding.group);
    if (category !== null) await updateUserData({ coach: withMemoryCategory(prefs, note, category, state.memory) });
    setAdding(null);
  };

  const moveBlocked = (note: CoachMemoryNote, group: MemoryGroup): boolean => kindOfGroup(group) !== note.kind && kindFull(state.memory, kindOfGroup(group));

  const saveEdit = async (note: CoachMemoryNote): Promise<void> => {
    if (editing === null) return;
    if (!validNote(editing.text) || moveBlocked(note, editing.group)) {
      refused();
      return;
    }
    if (!(await controller.updateMemory(editing.id, editing.text, kindOfGroup(editing.group)))) return;
    const category = categoryOfGroup(editing.group);
    if (category !== null && editing.group !== groupOf(prefs, note)) await updateUserData({ coach: withMemoryCategory(prefs, note, category, state.memory) });
    setEditing(null);
  };

  const remove = async (note: CoachMemoryNote): Promise<void> => {
    if (!(await controller.deleteMemory(note.id))) return;
    setEditing(null);
    if (prefs.memoryCategories[memoryKey(note)] !== undefined) {
      await updateUserData({ coach: withoutMemoryCategories(prefs, state.memory.filter((other) => other.id !== note.id)) });
    }
  };

  const noteRow = (note: CoachMemoryNote) => {
    if (editing?.id !== note.id) {
      return (
        <MemoryRow
          note={note}
          onPress={() => {
            setAdding(null);
            setEditing({ id: note.id, text: note.text, group: groupOf(prefs, note) });
          }}
        />
      );
    }
    const error = !validNote(editing.text) ? t('coach.memory.invalid', { max: MEMORY_NOTE_LENGTH }) : moveBlocked(note, editing.group) ? fullText(t, kindOfGroup(editing.group)) : null;
    return (
      <View testID={`coach-memory-edit-${note.id}`}>
        <MemoryForm
          label={t('coach.memory.editLabel')}
          text={editing.text}
          onChangeText={(text) => setEditing({ ...editing, text })}
          error={error}
          groups={ALL_GROUPS}
          group={editing.group}
          onGroup={(group) => setEditing({ ...editing, group })}
          saveLabel={t('common.save')}
          onSave={() => void saveEdit(note)}
          onCancel={() => setEditing(null)}
          onDelete={() => void remove(note)}
          inputTestID="coach-memory-edit-input"
          saveTestID="coach-memory-edit-save"
          deleteTestID={`coach-memory-delete-${note.id}`}
        />
      </View>
    );
  };

  const addForm = (form: Adding) => {
    const kind = kindOfGroup(form.group);
    const error = kindFull(state.memory, kind) ? fullText(t, kind) : form.invalid ? t('coach.memory.invalid', { max: MEMORY_NOTE_LENGTH }) : null;
    return (
      <MemoryForm
        label={t('coach.memory.addLabel')}
        text={form.text}
        onChangeText={(text) => setAdding({ ...form, text, invalid: false })}
        error={error}
        groups={form.section === 'profile' ? PROFILE_GROUPS : null}
        group={form.group}
        onGroup={(group) => setAdding({ ...form, group, invalid: false })}
        saveLabel={t('coach.memory.add')}
        onSave={() => void add()}
        onCancel={() => setAdding(null)}
        inputTestID="coach-memory-input"
        saveTestID="coach-memory-add"
      />
    );
  };

  const divided = (rows: ReadonlyArray<{ key: string; node: ReactNode }>) =>
    rows.map(({ key, node }, index) => (
      <View key={key} style={index === 0 ? null : { borderTopWidth: 1, borderTopColor: colors.border }}>
        {node}
      </View>
    ));

  const sectionRows = (section: MemorySection): Array<{ key: string; node: ReactNode }> => {
    const form = adding?.section === section ? [{ key: 'add', node: addForm(adding) }] : [];
    if (section !== 'profile') {
      const notes = section === 'note' ? notesNewestFirst(state.memory) : state.memory.filter((note) => note.kind === 'correction');
      return [...form, ...notes.map((note) => ({ key: String(note.id), node: noteRow(note) }))];
    }
    const items = state.memory.filter((note) => note.kind === 'profile' || note.kind === 'avoid');
    const groups = PROFILE_GROUPS.map((group) => ({ group, notes: items.filter((note) => groupOf(prefs, note) === group) })).filter((entry) => entry.notes.length > 0);
    return [
      ...form,
      ...groups.map(({ group, notes }) => ({
        key: group,
        node: (
          <View testID={`coach-memory-group-${group}`}>
            <AppText variant="label" muted accessibilityRole="header" style={{ fontWeight: '600', paddingTop: spacing.md }}>
              {t(groupLabel(group))}
            </AppText>
            {divided(notes.map((note) => ({ key: String(note.id), node: noteRow(note) })))}
          </View>
        ),
      })),
    ];
  };

  return (
    <HealthPage title={t('coach.memory.title')} tint="coach" testID="coach-memory">
      {state.error === 'storage' ? <ErrorCard message={t('coach.error.storage')} /> : null}
      <ListGroup>
        <ListRow
          title={t('coach.memory.toggle')}
          subtitle={memoryOn ? t('coach.memory.toggleBody') : t('coach.memory.offNote')}
          chevron={false}
          right={<Toggle label={t('coach.memory.toggle')} value={memoryOn} onChange={(value) => void updateUserData({ coach: { ...prefs, memory: value } })} testID="coach-memory-toggle" />}
        />
      </ListGroup>
      <AppText variant="label" muted>
        {t('coach.memory.body')}
      </AppText>
      {state.memory.length === 0 ? (
        <AppText variant="body" muted testID="coach-memory-empty">
          {t('coach.memory.empty')}
        </AppText>
      ) : null}

      {MEMORY_SECTIONS.map((section) => {
        const rows = sectionRows(section);
        const title = t(`coach.memory.section.${section}`);
        return (
          <View key={section} style={{ gap: spacing.sm }} testID={`coach-memory-section-${section}`}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm }}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <AppText variant="section" accessibilityRole="header">
                  {title}
                </AppText>
                <AppText variant="label" muted>
                  {t(`coach.memory.section.${section}Body`)}
                </AppText>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('coach.memory.addTo', { group: title })}
                onPress={() => openAdd(section)}
                hitSlop={10}
                testID={`coach-memory-add-to-${section}`}
                style={{ minHeight: 44, justifyContent: 'center', flexShrink: 0 }}>
                <AppText variant="link">{t('coach.memory.addShort')}</AppText>
              </Pressable>
            </View>
            {rows.length > 0 ? <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>{divided(rows)}</Card> : null}
          </View>
        );
      })}
      <AppText variant="label" muted style={{ textAlign: 'center' }} testID="coach-memory-count">
        {t('coach.memory.count', { count: notesNewestFirst(state.memory).length, max: COACH_MEMORY_LIMITS.note })}
      </AppText>
      <Button label={t('coach.memory.add')} variant="secondary" icon="plus" onPress={() => openAdd('note')} testID="coach-memory-add-note" />
    </HealthPage>
  );
}
