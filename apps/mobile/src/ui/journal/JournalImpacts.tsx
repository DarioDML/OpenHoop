import { router } from 'expo-router';
import { useMemo, useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { readinessImpacts } from '@/data/dailyDerived';
import type { MetricKey } from '@/data/derived';
import { MIN_DAYS_PER_SIDE } from '@/data/healthDerived';
import { rankBehaviourImpacts, type UnderLogged } from '@/data/journalImpacts';
import { sortNotesNewestFirst } from '@/data/journalNotes';
import { findQuestion, trackedQuestions } from '@/data/journalQuestions';
import { termName, type TermId } from '@/data/terms';
import { countKey, type TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatNumber, formatSigned } from '@/lib/format';
import { formatLoad } from '@/lib/loadDisplay';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Button, Segmented } from '@/ui/controls';
import { CapRow } from '@/ui/daily/bits';
import { JournalNoteCard } from '@/ui/health/JournalNoteCard';
import { CapHeader } from '@/ui/ListGroup';
import { ImpactRow } from '@/ui/readiness/ImpactRow';
import { Section } from '@/ui/Section';
import { Sheet } from '@/ui/Sheet';
import { StateCard } from '@/ui/StateCard';
import { radius, spacing, useTheme } from '@/ui/theme';

type ImpactMetric = Extract<MetricKey, 'readiness' | 'sleepScore' | 'hrv'>;

interface Outcome {
  key: ImpactMetric;
  term: TermId;
  nameKey: TranslationKey;
}

const OUTCOMES: readonly Outcome[] = [
  { key: 'readiness', term: 'readiness', nameKey: 'journal.insights.metric.readiness' },
  { key: 'sleepScore', term: 'sleepScore', nameKey: 'journal.insights.metric.sleepScore' },
  { key: 'hrv', term: 'hrv', nameKey: 'journal.insights.metric.hrv' },
];

const MIN_SCALE = 15;
const RECENT_NOTES = 3;

interface Props {
  infoOpen: boolean;
  onCloseInfo: () => void;
  onOpenLog: () => void;
}

export function JournalImpacts({ infoOpen, onCloseInfo, onOpenLog }: Props): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { days, userData, journalNotes } = useAppData();
  const [metric, setMetric] = useState<ImpactMetric>('readiness');
  const outcome = OUTCOMES.find((item) => item.key === metric) ?? OUTCOMES[0];
  const metricName = outcome === undefined ? '' : t(outcome.nameKey);
  const questions = useMemo(() => trackedQuestions(userData.journalQuestions, userData.journal), [userData.journalQuestions, userData.journal]);
  const behaviours = useMemo(() => rankBehaviourImpacts(days, userData.journal, questions, metric), [days, userData.journal, questions, metric]);
  const answeredAny = Object.values(userData.journal).some((answers) => Object.keys(answers).length > 0);
  const scale = Math.max(MIN_SCALE, ...behaviours.ranked.map((item) => Math.abs(item.effectPct)));
  const comparisons = readinessImpacts(days);
  const recentNotes = sortNotesNewestFirst(journalNotes).slice(0, RECENT_NOTES);

  const nameOf = (questionId: string): string => {
    const question = findQuestion(questionId);
    return question === undefined ? questionId : t(question.nameKey);
  };

  const needsRow = (item: UnderLogged, index: number, total: number) => (
    <View
      key={item.questionId}
      testID={`needs-${item.questionId}`}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 68, paddingVertical: spacing.sm }, index < total - 1 ? { borderBottomWidth: 1, borderBottomColor: colors.border } : null]}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <AppText variant="body" style={{ fontWeight: '500' }}>
          {nameOf(item.questionId)}
        </AppText>
        <AppText variant="label" muted>
          {t(item.side === 'with' ? 'journal.insights.needsWith' : 'journal.insights.needsWithout', { have: item.have, need: item.need })}
        </AppText>
      </View>
      <View style={{ width: 80, height: 6, borderRadius: radius.pill, backgroundColor: colors.surface3 }}>
        <View style={{ width: `${Math.min(100, (item.have / Math.max(1, item.need)) * 100)}%`, height: 6, borderRadius: radius.pill, backgroundColor: colors.purple }} />
      </View>
    </View>
  );

  return (
    <View style={{ gap: spacing.md }} testID="journal-impacts">
      <Segmented<ImpactMetric>
        options={OUTCOMES.map((item) => ({ value: item.key, label: termName(item.term, t, true), testID: `impacts-metric-${item.key}` }))}
        value={metric}
        onChange={setMetric}
        testID="impacts-metric"
      />
      <AppText variant="label" muted>
        {t('journal.insights.introMetric', { metric: metricName })}
      </AppText>

      {!answeredAny ? (
        <StateCard
          testID="behaviours-empty"
          icon="journal"
          tone="neutral"
          title={t('readinessImpacts.emptyTitle')}
          body={t('readinessImpacts.emptyBody', { min: MIN_DAYS_PER_SIDE })}
          actionLabel={t('readinessImpacts.emptyAction')}
          onAction={onOpenLog}
        />
      ) : (
        <>
          {behaviours.ranked.length > 0 ? (
            <Card testID="impacts-ranked" style={{ gap: 0, paddingVertical: spacing.xs }}>
              {behaviours.ranked.map((item, i) => {
                const name = nameOf(item.questionId);
                const confidence = t(`readinessImpacts.confidence.${item.confidence}`);
                return (
                  <ImpactRow
                    key={item.questionId}
                    testID={`behaviour-${item.questionId}`}
                    name={name}
                    effectPct={item.effectPct}
                    scale={scale}
                    logged={item.nWith}
                    confidence={item.confidence}
                    divider={i < behaviours.ranked.length - 1}
                    detail={`${t('journal.insights.compare', { withAvg: formatNumber(item.withAvg, 0, language), withoutAvg: formatNumber(item.withoutAvg, 0, language) })} · ${t('journal.insights.counts', { nWith: item.nWith, nWithout: item.nWithout })}`}
                    a11yLabel={t('journal.insights.rowA11y', { name, value: `${formatSigned(Math.round(item.effectPct), 0, language)}%`, metric: metricName, count: item.nWith, confidence })}
                  />
                );
              })}
            </Card>
          ) : (
            <AppText variant="body" muted testID="impacts-none-ranked">
              {t('journal.insights.needsMore', { min: MIN_DAYS_PER_SIDE })}
            </AppText>
          )}
          {behaviours.needsMore.length > 0 ? (
            <>
              <CapHeader title={t('journal.insights.needsTitle')} />
              <Card style={{ paddingVertical: spacing.xs, gap: 0 }} testID="impacts-needs">
                {behaviours.needsMore.map((item, index) => needsRow(item, index, behaviours.needsMore.length))}
              </Card>
              <AppText variant="caption" muted>
                {`${t('journal.insights.needsMore', { min: MIN_DAYS_PER_SIDE })} ${t('readinessImpacts.needsTail')}`}
              </AppText>
            </>
          ) : null}
        </>
      )}

      <CapRow title={`${t('readinessImpacts.fromData')} · ${termName('readiness', t)}`} />
      <AppText variant="label" muted>
        {t('readinessx.impactsIntro')}
      </AppText>
      {comparisons.length === 0 ? (
        <StateCard testID="impacts-empty" icon="trends" tone="neutral" title={t('readinessx.impactsEmptyTitle')} body={t(countKey(days.length, 'readinessx.impactsEmptyBodyOne', 'readinessx.impactsEmptyBody'), { days: days.length })} />
      ) : (
        comparisons.map((impact) => {
          const sleepBased = impact.id === 'sleep';
          const threshold = sleepBased ? formatNumber(impact.threshold, 1, language) : formatLoad(impact.threshold, language);
          const diff = Math.round(impact.difference);
          return (
            <Card key={impact.id} testID={`impact-${impact.id}`} style={{ gap: spacing.sm }}>
              <AppText variant="cardTitle">{sleepBased ? t('readinessx.impact.sleepTitle') : t('readinessx.impact.loadTitle')}</AppText>
              <Chip label={t('readinessx.impact.diff', { value: formatSigned(diff, 0, language) })} tone={Math.abs(diff) < 3 ? 'neutral' : diff > 0 ? 'positive' : 'warning'} />
              <AppText variant="body" soft testID={`impact-${impact.id}-text`}>
                {sleepBased
                  ? t('readinessx.impact.sleepBody', { threshold, high: formatNumber(impact.meanHigh, 0, language), low: formatNumber(impact.meanLow, 0, language) })
                  : t('readinessx.impact.loadBody', { threshold, high: formatNumber(impact.meanHigh, 0, language), low: formatNumber(impact.meanLow, 0, language) })}
              </AppText>
              <AppText variant="caption" muted>
                {t('readinessx.impact.sample', { high: impact.nHigh, low: impact.nLow })}
              </AppText>
            </Card>
          );
        })
      )}

      <AppText variant="label" muted>
        {`${t('journal.insights.method')} ${t('journal.insights.footnote')}`}
      </AppText>

      <Section title={t('journal.insights.notesTitle')}>
        {recentNotes.length === 0 ? (
          <AppText variant="body" muted testID="insights-notes-empty">
            {t('journal.insights.notesEmpty')}
          </AppText>
        ) : (
          recentNotes.map((note) => <JournalNoteCard key={note.id} note={note} />)
        )}
        <Button label={t('journal.insights.notesAll')} variant="secondary" onPress={() => router.push('/journal/log')} testID="insights-notes-all" />
      </Section>

      <Sheet visible={infoOpen} onClose={onCloseInfo} title={t('readinessImpacts.info.title')} testID="impacts-info-sheet">
        <View style={{ gap: spacing.md }}>
          <AppText variant="body" soft>
            {t('readinessImpacts.info.body')}
          </AppText>
          <AppText variant="body" soft>
            {t('readinessImpacts.info.confidence')}
          </AppText>
          <AppText variant="bodyStrong">{t('readinessx.impactsNoteTitle')}</AppText>
          <AppText variant="body" soft>
            {t('readinessx.impactsNote')}
          </AppText>
        </View>
      </Sheet>
    </View>
  );
}
