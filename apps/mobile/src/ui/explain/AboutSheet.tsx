import { router, type Href } from 'expo-router';
import { useRef, type ReactElement } from 'react';
import { Pressable, ScrollView, View, type LayoutChangeEvent } from 'react-native';

import { stepsForDay } from '@/data/activityDerived';
import { calculationOptions, choiceForTerm } from '@/data/calculationChoice';
import { useAppData } from '@/data/context';
import { MIN_BASELINE_NIGHTS } from '@/data/derived';
import { detailFor, type DetailContent, type DetailPart } from '@/data/detailSheet';
import { caloriesForDay } from '@/data/energyDerived';
import type { MissingExplanation } from '@/data/explainMissing';
import { buildingProgress } from '@/data/progress';
import { TERMS, basisKey, termFull, termName, type TermId, type TermSpec } from '@/data/terms';
import { useWeightKg } from '@/data/useWeight';
import { countKey } from '@/i18n';
import { useT, type TFunction } from '@/i18n/useT';
import { unitText, useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { CalculationCard } from '@/ui/calculation/CalculationCard';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import { useLayout } from '@/ui/layout';
import { Num } from '@/ui/Num';
import { ParityBadge } from '@/ui/ParityBadge';
import { Sheet } from '@/ui/Sheet';
import { stageLabel } from '@/ui/sleep/stageLabel';
import { radius, spacing, useTheme } from '@/ui/theme';

import { Last7Card, StageTiming, WakeTimes, ZoneSources, useDetailEpochs } from './DetailSections';
import type { DetailFocus, ExplainFacts, ExplainShown, ExplainTarget } from './ExplainProvider';
import { ProgressDots } from './ProgressDots';
import { missingStatus } from './whyText';

interface Props {
  target: ExplainTarget;
  missing: MissingExplanation | null;
  focus?: DetailFocus;
  onClose: () => void;
}

const RANGE_TERMS: readonly TermId[] = ['hrv', 'restingHr', 'respiratoryRate', 'spo2', 'skinTemp'];
const HR_STAT_KEYS = { min: 'loadx.hr.min', avg: 'loadx.hr.avg', max: 'loadx.hr.max' } as const;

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

/** One sheet for a metric: the explain-in-place sheet and the "tap for more" detail sheet. */
export function DetailSheet({ target, missing, focus = 'top', onClose }: Props): ReactElement {
  const spec = TERMS[target.term];
  return spec.points === undefined ? <MetricDetail target={target} missing={missing} focus={focus} onClose={onClose} /> : <PointsAbout target={target} spec={spec} onClose={onClose} />;
}

export const AboutSheet = DetailSheet;

function partName(t: TFunction, term: TermId, part: DetailPart | undefined): string {
  if (part?.kind === 'stage') return t(stageLabel(part.stage));
  if (part?.kind === 'zone') return t('zone.label', { zone: part.zone + 1 });
  if (part?.kind === 'heartRate') return `${termName(term, t)} · ${t(HR_STAT_KEYS[part.stat])}`;
  return termName(term, t);
}

function shownFrom(target: ExplainTarget, content: DetailContent, unit: string | null): ExplainShown | null {
  if (target.shown !== null) return target.shown;
  return content.value === null ? null : { value: content.value, unit, reason: null };
}

function typicalLabel(t: TFunction, content: DetailContent): { label: string; tone: 'positive' | 'warning' | 'neutral' } | null {
  const typical = content.typical;
  if (typical === undefined) return null;
  const mark = typical.inRange === null ? '·' : typical.inRange ? '✓' : '!';
  return { label: `${mark} ${t('detail.typical', { low: typical.low, high: typical.high })}`, tone: typical.inRange === null ? 'neutral' : typical.inRange ? 'positive' : 'warning' };
}

function MetricDetail({ target, missing, focus, onClose }: Required<Pick<Props, 'focus'>> & Props): ReactElement {
  const { t, language } = useT();
  const { narrow } = useLayout();
  const units = useUnits();
  const { days, algoChoices, userData, profile, healthConnect } = useAppData();
  const weightKg = useWeightKg();
  const scroll = useRef<ScrollView>(null);
  const scrolled = useRef(false);
  const spec = TERMS[target.term];
  const part = target.part;
  const epochs = useDetailEpochs(target.term, days, target.index);
  const content = detailFor(target.term, days, target.index, {
    language,
    units,
    part,
    epochs: epochs.byDay,
    calories: (d) => caloriesForDay(d, userData, weightKg, profile).estimate?.totalKcal ?? null,
    steps: (d) => stepsForDay(d, healthConnect.state.steps).steps,
  });
  const day = days[target.index];
  const unit = content.unit === null ? null : unitText(content.unit, units, t);
  const shown = shownFrom(target, content, unit);
  const name = partName(t, target.term, part);
  const typical = shown?.value === null ? null : typicalLabel(t, content);
  const rangeProgress = RANGE_TERMS.includes(target.term) ? buildingProgress('normalRange', days, target.index) : null;
  const last = target.index === days.length - 1;
  const night = spec.window === 'night';
  const label = night ? t('explain.yourNight') : last ? t('explain.today') : t('explain.thatDay');
  const choice = choiceForTerm(target.term);
  const inUse = choice === null ? null : (calculationOptions(choice, algoChoices).find((o) => o.active) ?? null);
  const basis = inUse === null ? basisKey(spec, days[target.index] ?? days[days.length - 1]) : null;
  const href = target.href ?? content.href;
  const dayEpochs = day === undefined ? null : (epochs.byDay.get(day.day) ?? null);

  const go = (to: Href): void => {
    onClose();
    router.push(to);
  };

  const onWhatLayout = (event: LayoutChangeEvent): void => {
    if (focus !== 'whatItIs' || scrolled.current) return;
    scrolled.current = true;
    scroll.current?.scrollTo({ y: event.nativeEvent.layout.y, animated: false });
  };

  return (
    <Sheet visible onClose={onClose} title={name} subtitle={t(termFull(target.term))} testID="about-sheet" scrollRef={scroll}>
      {shown === null ? null : (
        <Card style={{ gap: spacing.sm }} testID="about-shown">
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap' }} testID="detail-value-row">
            <AppText variant="capSmall" muted>
              {label}
            </AppText>
            {shown.value !== null ? (
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs, flexShrink: 1 }}>
                <Num size={34}>{shown.value}</Num>
                {shown.unit === null || shown.unit === '' ? null : (
                  <AppText variant="body" muted>
                    {shown.unit}
                  </AppText>
                )}
              </View>
            ) : null}
          </View>
          {typical === null ? null : <Chip label={typical.label} tone={typical.tone} testID="detail-typical" />}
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
      {day !== undefined && content.extra === 'stageTiming' && part?.kind === 'stage' ? <StageTiming day={day} stage={part.stage} epochs={dayEpochs} loaded={epochs.loaded} /> : null}
      {day !== undefined && content.extra === 'zoneSources' && part?.kind === 'zone' ? <ZoneSources day={day} zone={part.zone} /> : null}
      {day !== undefined && content.extra === 'wakeTimes' ? <WakeTimes day={day} epochs={dayEpochs} loaded={epochs.loaded} /> : null}
      {content.history ? (
        <Last7Card content={content} term={target.term} name={name} night={night} noDays={days.length === 0} stage={part?.kind === 'stage' ? part.stage : null} zone={part?.kind === 'zone' ? part.zone : null} />
      ) : (
        <AppText variant="label" muted testID="detail-no-history">
          {t('detail.noHistory')}
        </AppText>
      )}
      <Card style={{ gap: spacing.sm }} testID="detail-what" onLayout={onWhatLayout}>
        <AppText variant="capSmall" muted accessibilityRole="header">
          {t('detail.whatItIs')}
        </AppText>
        <AppText variant="lead" soft>
          {t(content.whatItIs, spec.bodyParams)}
        </AppText>
      </Card>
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
        {content.level === null ? null : <ParityBadge level={content.level} long />}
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
      {href === null ? null : (
        <View style={{ flexDirection: narrow ? 'column' : 'row', gap: spacing.md }} testID="detail-links">
          <Button label={t('detail.open', { name })} onPress={() => go(href)} testID="detail-open" style={narrow ? undefined : { flex: 1 }} />
        </View>
      )}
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
