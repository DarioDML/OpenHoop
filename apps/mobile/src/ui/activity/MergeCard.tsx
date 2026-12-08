import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { mergeCandidates, mergedSources, mergeTarget, type MergeTarget } from '@/data/activities';
import type { ActivityEntry } from '@/data/activities';
import { useAppData } from '@/data/context';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatClock, formatShortDay } from '@/lib/format';
import { unixToIsoDate } from '@/lib/dates';
import { entryTitle } from '@/ui/activity/entries';
import { AppText } from '@/ui/AppText';
import { Card, CardHeader } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { Divider } from '@/ui/daily/bits';
import { ListRow } from '@/ui/ListGroup';
import { spacing, useTheme } from '@/ui/theme';
import type { WorkoutRecord } from '@openhoop/core';

interface Props {
  entry: ActivityEntry;
  workout: WorkoutRecord | null;
  tzOffsetS: number;
}

export function MergeCard({ entry, workout, tzOffsetS }: Props) {
  const { days, activities, mergeEntries, splitMerged } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const sources = mergedSources(activities, entry.id);
  const candidates = mergeCandidates(days, activities, entry);
  const self: MergeTarget | null = workout !== null && entry.id === null ? { kind: 'detected', workout } : mergeTarget(entry, []);

  const split = async (id: number): Promise<void> => {
    setBusy(true);
    const ok = await splitMerged(id);
    setBusy(false);
    if (!ok) setProblem('activity.merge.problem.error');
  };

  if (sources.length > 0 && entry.id !== null) {
    const id = entry.id;
    return (
      <Card testID="detail-merged" style={{ gap: spacing.md }}>
        <CardHeader title={t('activity.merge.mergedTitle')} />
        <AppText variant="label" muted>
          {t('activity.merge.mergedBody', { count: sources.length })}
        </AppText>
        {problem !== null ? (
          <AppText variant="label" color={colors.negative} testID="detail-merge-problem">
            {t(problem)}
          </AppText>
        ) : null}
        <Button testID="detail-unmerge" label={t('activity.merge.split')} icon="undo" variant="secondary" disabled={busy} onPress={() => void split(id)} />
      </Card>
    );
  }
  if (self === null || candidates.length === 0) return null;

  const toggle = (key: string): void => {
    setProblem(null);
    setPicked((current) => (current.includes(key) ? current.filter((k) => k !== key) : [...current, key]));
  };

  const merge = async (): Promise<void> => {
    const targets = [self, ...candidates.filter((c) => picked.includes(c.key)).map((c) => c.target)];
    if (targets.length < 2) return;
    setBusy(true);
    const outcome = await mergeEntries(targets);
    setBusy(false);
    if (outcome.ok) {
      setOpen(false);
      setPicked([]);
      router.replace({ pathname: '/activity/details', params: { id: String(outcome.id) } });
    } else {
      setProblem(`activity.merge.problem.${outcome.problem}`);
    }
  };

  if (!open) {
    return (
      <Button testID="detail-merge-open" label={t('activity.merge.open')} icon="layers" variant="secondary" onPress={() => setOpen(true)} />
    );
  }

  return (
    <Card testID="detail-merge" style={{ gap: spacing.md }}>
      <CardHeader title={t('activity.merge.title')} />
      <AppText variant="label" muted>
        {t('activity.merge.body')}
      </AppText>
      <View>
        {candidates.map((candidate, i) => {
          const on = picked.includes(candidate.key);
          const day = unixToIsoDate(candidate.entry.start, tzOffsetS);
          return (
            <View key={candidate.key}>
              {i > 0 ? <Divider /> : null}
              <ListRow
                testID={`detail-merge-${candidate.key}`}
                title={entryTitle(t, candidate.entry)}
                subtitle={`${formatShortDay(day, language)} · ${formatClock(candidate.entry.start, tzOffsetS)}–${formatClock(candidate.entry.end, tzOffsetS)}`}
                leading={<Icon name={on ? 'checkCircle' : 'circle'} color={on ? colors.accent : colors.textMuted} size={22} />}
                chevron={false}
                onPress={() => toggle(candidate.key)}
              />
            </View>
          );
        })}
      </View>
      {problem !== null ? (
        <AppText variant="label" color={colors.negative} testID="detail-merge-problem" accessibilityLiveRegion="polite">
          {t(problem)}
        </AppText>
      ) : null}
      <Button
        testID="detail-merge-confirm"
        label={t('activity.merge.confirm', { count: picked.length + 1 })}
        icon="layers"
        disabled={busy || picked.length === 0}
        onPress={() => void merge()}
      />
      <Button testID="detail-merge-cancel" label={t('common.cancel')} variant="tertiary" disabled={busy} onPress={() => setOpen(false)} />
    </Card>
  );
}
