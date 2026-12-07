import type { CoachMemoryKind, CoachMemoryNote } from '@openhoop/core';
import { COACH_MEMORY_LIMITS } from '@openhoop/core/coach-memory-kinds';
import { Pressable, View } from 'react-native';

import { MEMORY_NOTE_LENGTH } from '@/coach/controller';
import { groupLabel, type MemoryGroup } from '@/coach/memoryGroups';
import type { TFunction } from '@/i18n/useT';
import { useT } from '@/i18n/useT';
import { formatWeekdayDate, todayIso } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Pill } from '@/ui/Chip';
import { Button, Field } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { spacing, useTheme } from '@/ui/theme';

export function validNote(text: string): boolean {
  const trimmed = text.trim();
  return trimmed !== '' && trimmed.length <= MEMORY_NOTE_LENGTH;
}

export function fullText(t: TFunction, kind: CoachMemoryKind): string {
  const max = COACH_MEMORY_LIMITS[kind];
  if (kind === 'note') return t('coach.memory.full', { max });
  if (kind === 'correction') return t('coach.memory.fullCorrections', { max });
  return t(`coach.memory.full.${kind}`);
}

export function GroupPicker({ groups, value, onChange }: { groups: readonly MemoryGroup[]; value: MemoryGroup; onChange: (group: MemoryGroup) => void }) {
  const { t } = useT();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
      {groups.map((group) => (
        <Pill key={group} label={t(groupLabel(group))} selected={value === group} onPress={() => onChange(group)} testID={`coach-memory-category-${group}`} />
      ))}
    </View>
  );
}

interface FormProps {
  label: string;
  text: string;
  onChangeText: (text: string) => void;
  error: string | null;
  groups: readonly MemoryGroup[] | null;
  group: MemoryGroup;
  onGroup: (group: MemoryGroup) => void;
  saveLabel: string;
  onSave: () => void;
  onCancel: () => void;
  onDelete?: () => void;
  inputTestID: string;
  saveTestID: string;
  deleteTestID?: string;
}

export function MemoryForm({ label, text, onChangeText, error, groups, group, onGroup, saveLabel, onSave, onCancel, onDelete, inputTestID, saveTestID, deleteTestID }: FormProps) {
  const { t } = useT();
  return (
    <View style={{ gap: spacing.md, paddingVertical: spacing.md }}>
      <Field label={label} value={text} onChangeText={onChangeText} maxLength={MEMORY_NOTE_LENGTH + 20} autoFocus error={error !== null} hint={error ?? undefined} testID={inputTestID} />
      {groups === null ? null : <GroupPicker groups={groups} value={group} onChange={onGroup} />}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Button label={saveLabel} variant="secondary" onPress={onSave} style={{ flexGrow: 1 }} testID={saveTestID} />
        <Button label={t('common.cancel')} variant="tertiary" onPress={onCancel} testID="coach-memory-cancel" />
      </View>
      {onDelete === undefined ? null : <Button label={t('coach.memory.deleteNote')} variant="danger" icon="trash" onPress={onDelete} testID={deleteTestID} />}
    </View>
  );
}

export function MemoryRow({ note, onPress }: { note: CoachMemoryNote; onPress: () => void }) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const day = formatWeekdayDate(todayIso(new Date(note.createdAt * 1000)), language);
  const dated = note.kind === 'note';
  const from = note.source === 'coach' ? t('coach.memory.fromCoach') : t('coach.memory.fromYou');
  const title = dated ? `${day} · ${note.text}` : note.text;
  const subtitle = !dated && note.source === 'coach' ? `${from} · ${day}` : from;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
      accessibilityHint={t('coach.memory.editHint')}
      onPress={onPress}
      testID={`coach-memory-edit-button-${note.id}`}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingVertical: spacing.md, opacity: pressed ? 0.7 : 1 })}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <AppText variant="body" style={{ fontWeight: '500' }}>
          {title}
        </AppText>
        <AppText variant="caption" muted>
          {subtitle}
        </AppText>
      </View>
      <Icon name="chevronRight" color={colors.textMuted} size={18} />
    </Pressable>
  );
}
