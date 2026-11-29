import { router, type Href } from 'expo-router';
import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { calculationOptions, choiceForTerm } from '@/data/calculationChoice';
import { useAppData } from '@/data/context';
import { MIN_BASELINE_NIGHTS } from '@/data/derived';
import type { MissingExplanation } from '@/data/explainMissing';
import { buildingProgress } from '@/data/progress';
import { TERMS, basisKey, termFull, type TermId, type TermSpec } from '@/data/terms';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { CalculationCard } from '@/ui/calculation/CalculationCard';
import { Card } from '@/ui/Card';
import { useLayout } from '@/ui/layout';
import { Num } from '@/ui/Num';
import { ParityBadge } from '@/ui/ParityBadge';
import { Sheet } from '@/ui/Sheet';
import { radius, spacing, useTheme } from '@/ui/theme';

import type { ExplainFacts, ExplainTarget } from './ExplainProvider';
import { ProgressDots } from './ProgressDots';
import { missingStatus } from './whyText';

interface Props {
  target: ExplainTarget;
  missing: MissingExplanation | null;
  onClose: () => void;
}

const RANGE_TERMS: readonly TermId[] = ['hrv', 'restingHr', 'respiratoryRate', 'spo2', 'skinTemp'];

function FactsCard({ facts }: { facts: ExplainFacts }): ReactElement {
  const { colors } = useTheme();
  return (
    <Card style={{ gap: 0, paddingVertical: 2 }} testID="about-facts">
      {facts.heading === null ? null : (
        <AppText variant="capSmall" muted style={{ paddingTop: spacing.md, paddingBottom: spacing.xs }}>
          {facts.heading}
        </AppText>
      )}
      {facts.rows.map((row, i) => {
        const divider = i < facts.rows.length - 1 ? { borderBottomWidth: 1, borderBottomColor: colors.border } : null;
        return facts.layout === 'stacked' ? (
          <View key={row.label} testID={`about-fact-${i}`} style={[{ gap: spacing.xs, paddingVertical: spacing.md }, divider]}>
            <AppText variant="capSmall" muted>
              {row.label}
            </AppText>
            <Num size={28}>{row.value}</Num>
            <AppText variant="caption" soft>
              {row.caption}
            </AppText>
          </View>
        ) : (
          <View key={row.label} testID={`about-fact-${i}`} style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm }, divider]}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <AppText variant="bodyStrong">{row.label}</AppText>
              <AppText variant="caption" muted>
                {row.caption}
              </AppText>
            </View>
            {row.value === '' ? null : (
              <Num size={24} style={{ flexShrink: 0, textAlign: 'right' }}>
                {row.value}
              </Num>
            )}
          </View>
        );
      })}
    </Card>
  );
}

function PointsAbout({ target, spec, onClose }: { target: ExplainTarget; spec: TermSpec; onClose: () => void }): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const { days } = useAppData();
  const basis = basisKey(spec, days[target.index] ?? days[days.length - 1]);
  const dot = target.term === 'offNight' ? colors.purple : colors.info;
  const points = spec.points ?? [];
  return (
    <Sheet visible onClose={onClose} title={t(spec.name)} subtitle={t(termFull(target.term))} testID="about-sheet">
      <AppText variant="body" soft>
        {t(spec.body, spec.bodyParams)}
      </AppText>
      {target.facts === undefined ? null : <FactsCard facts={target.facts} />}
      <View>
        {points.map((point, i) => (
          <View
            key={point.title}
            style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: i < points.length - 1 ? 1 : 0, borderBottomColor: colors.border }}>
            <View style={{ width: 8, height: 8, borderRadius: radius.pill, backgroundColor: dot, marginTop: 7 }} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="bodyStrong">{t(point.title)}</AppText>
              <AppText variant="caption" muted>
                {t(point.body)}
              </AppText>
            </View>
          </View>
        ))}
      </View>
      {spec.note === undefined ? null : (
        <AppText variant="label" muted>
          {t(spec.note)}
        </AppText>
      )}
      {basis === null ? null : (
        <AppText variant="caption" muted testID="about-basis" style={{ paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border }}>
          {t('explain.basedOn', { sources: t(basis) })}
        </AppText>
      )}
    </Sheet>
  );
}

export function AboutSheet({ target, missing, onClose }: Props): ReactElement {
  const spec = TERMS[target.term];
  return spec.points === undefined ? <MetricAbout target={target} missing={missing} onClose={onClose} /> : <PointsAbout target={target} spec={spec} onClose={onClose} />;
}

function MetricAbout({ target, missing, onClose }: Props): ReactElement {
  const { t, language } = useT();
  const { narrow } = useLayout();
  const { days, algoChoices } = useAppData();
  const spec = TERMS[target.term];
  const { shown } = target;
  const rangeProgress = RANGE_TERMS.includes(target.term) ? buildingProgress('normalRange', days, target.index) : null;
  const last = target.index === days.length - 1;
  const label = spec.window === 'night' ? t('explain.yourNight') : last ? t('explain.today') : t('explain.thatDay');
  const choice = choiceForTerm(target.term);
  const inUse = choice === null ? null : (calculationOptions(choice, algoChoices).find((o) => o.active) ?? null);
  const basis = inUse === null ? basisKey(spec, days[target.index] ?? days[days.length - 1]) : null;

  const go = (href: Href): void => {
    onClose();
    router.push(href);
  };

  return (
    <Sheet visible onClose={onClose} title={t(spec.name)} subtitle={t(termFull(target.term))} testID="about-sheet">
      <AppText variant="lead" soft>
        {t(spec.body, spec.bodyParams)}
      </AppText>
      {shown === null ? null : (
        <Card style={{ gap: spacing.sm }} testID="about-shown">
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap' }}>
            <AppText variant="capSmall" muted>
              {label}
            </AppText>
            {shown.value !== null ? (
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs, flexShrink: 1 }}>
                <Num size={34}>{shown.value}</Num>
                {shown.unit === null ? null : (
                  <AppText variant="body" muted>
                    {shown.unit}
                  </AppText>
                )}
              </View>
            ) : null}
          </View>
          {shown.value === null && missing !== null ? <AppText variant="bodyStrong">{missingStatus(t, language, missing, 'sheet')}</AppText> : null}
          {rangeProgress === null ? null : (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap' }}>
              <AppText variant="label" muted style={{ flexShrink: 1 }}>
                {t(countKey(MIN_BASELINE_NIGHTS, 'explain.rangeAfterOne', 'explain.rangeAfter'), { count: MIN_BASELINE_NIGHTS })}
              </AppText>
              <ProgressDots progress={rangeProgress} />
            </View>
          )}
        </Card>
      )}
      {spec.lists === null ? null : (
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          {spec.lists.map((list) => (
            <Card key={list.title} style={{ flex: 1, gap: spacing.sm }}>
              <AppText variant="capSmall" muted>
                {t(list.title)}
              </AppText>
              <AppText variant="body" soft>
                {t(list.items)}
              </AppText>
            </Card>
          ))}
        </View>
      )}
      {choice === null || inUse === null ? null : <CalculationCard option={inUse} onChange={() => go({ pathname: '/settings/calculation', params: { metric: choice } })} />}
      <Card tone="outline" style={{ flexDirection: narrow ? 'column' : 'row', alignItems: 'flex-start', gap: spacing.md }} testID="about-level">
        {spec.level === null ? null : <ParityBadge level={spec.level} long />}
        <View style={{ flex: narrow ? undefined : 1, gap: spacing.xs }}>
          <AppText variant="label" muted>
            {t(spec.method)}
          </AppText>
          {basis === null ? null : (
            <AppText variant="caption" muted testID="about-basis">
              {t('explain.basedOn', { sources: t(basis) })}
            </AppText>
          )}
        </View>
      </Card>
      <Pressable accessibilityRole="link" onPress={() => go({ pathname: '/coach', params: { term: target.term } })} testID="about-coach" style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText variant="cap" muted>
          {t('explain.askCoach')}
        </AppText>
      </Pressable>
      <Pressable accessibilityRole="link" onPress={() => go('/settings/terms')} testID="about-all-terms" style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText variant="cap" muted>
          {t('explain.allTerms')}
        </AppText>
      </Pressable>
    </Sheet>
  );
}
