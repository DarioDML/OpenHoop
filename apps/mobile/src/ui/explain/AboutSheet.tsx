import type { DayRecord, StageEpochRow } from '@openhoop/core';
import { router, type Href } from 'expo-router';
import { useRef, type ComponentRef, type ReactElement } from 'react';
import { Pressable, View, type LayoutChangeEvent, type ScrollView } from 'react-native';

import { stepsForDay } from '@/data/activityDerived';
import { calculationOptions, choiceForTerm } from '@/data/calculationChoice';
import { useAppData } from '@/data/context';
import { MIN_BASELINE_NIGHTS } from '@/data/derived';
import { detailFor, type DetailContent, type DetailPart, type WeekPage } from '@/data/detailSheet';
import { caloriesForDay } from '@/data/energyDerived';
import type { MissingExplanation } from '@/data/explainMissing';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { autoFloors, customFloors, zoneRanges, zoneReference } from '@/data/profile';
import { buildingProgress } from '@/data/progress';
import { asleepFromTotals, wakeBouts } from '@/data/sleepDerived';
import { TERMS, basisKey, termFull, termName, type TermId, type TermSpec } from '@/data/terms';
import { useWeightKg } from '@/data/useWeight';
import { countKey, type TranslationKey } from '@/i18n';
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
import { stageTotalS } from '@/ui/StageSplit';
import { stageLabel } from '@/ui/sleep/stageLabel';
import { radius, spacing, useTheme } from '@/ui/theme';

import { LONG_WAKE_S, Last7Card, SectionCard, StageTiming, WakeTimes, ZoneSources, useDetailSignals } from './DetailSections';
import { useExplain, type DetailFocus, type ExplainFacts, type ExplainShown, type ExplainTarget } from './ExplainProvider';
import { ProgressDots } from './ProgressDots';
import { missingStatus } from './whyText';

interface Props {
  target: ExplainTarget;
  missing: MissingExplanation | null;
  focus?: DetailFocus;
  onClose: () => void;
}

const RANGE_TERMS: readonly TermId[] = ['hrv', 'restingHr', 'respiratoryRate', 'spo2', 'skinTemp'];
const WEEK_PAGE_KEYS: Readonly<Record<WeekPage, TranslationKey>> = { sleep: 'tabs.sleep', training: 'tabs.training', readiness: 'score.readiness' };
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
  if (part?.kind === 'zone') return t('detail.zone', { zone: part.zone + 1 });
  if (part?.kind === 'heartRate') return `${termName(term, t)} · ${t(HR_STAT_KEYS[part.stat])}`;
  return termName(term, t);
}

function shownFrom(target: ExplainTarget, content: DetailContent, unit: string | null): ExplainShown | null {
  if (target.shown !== null || target.glossary === true) return target.shown;
  return content.value === null ? null : { value: content.value, unit, reason: null };
}

function useZoneBpm(part: DetailPart | undefined): string | null {
  const { days, profile, observedMaxHr, algoChoices } = useAppData();
  const nowS = useExplain().nowS();
  if (part?.kind !== 'zone') return null;
  const reference = zoneReference(days, profile, nowS, observedMaxHr, algoChoices);
  const floors = customFloors(profile) ?? autoFloors(reference);
  const range = floors === null ? undefined : zoneRanges(floors, reference.max)[part.zone];
  if (range === undefined) return null;
  return range.high === null ? `≥${range.low}` : `${range.low}–${range.high}`;
}

function captionFor(t: TFunction, target: ExplainTarget, day: DayRecord | undefined, epochs: readonly StageEpochRow[], zoneBpm: string | null): string | null {
  const { part } = target;
  if (part?.kind === 'zone') return zoneBpm === null ? null : t('detail.zoneBpm', { range: zoneBpm });
  const totals = day?.sleep.stages?.totals ?? null;
  if (part?.kind === 'stage' && totals !== null) {
    const whole = part.stage === 'wake' ? stageTotalS(totals) : asleepFromTotals(totals);
    if (whole <= 0) return null;
    return t(part.stage === 'wake' ? 'lastNight.wakePct' : 'lastNight.stagePct', { pct: Math.round((totals[part.stage] / whole) * 100) });
  }
  if (target.term !== 'disturbances') return null;
  const long = wakeBouts(epochs).filter((bout) => bout.end - bout.start >= LONG_WAKE_S).length;
  return long === 0 ? null : t(countKey(long, 'detail.wakeCaption.one', 'detail.wakeCaption.other'), { count: long });
}

function MetricDetail({ target, missing, focus, onClose }: Props & { focus: DetailFocus }): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { narrow } = useLayout();
  const units = useUnits();
  const { days, algoChoices, userData, profile, healthConnect, cycle } = useAppData();
  const weightKg = useWeightKg();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const dragged = useRef(false);
  const signals = useDetailSignals(target.term, days, target.index);
  const { part } = target;
  const zoneBpm = useZoneBpm(part);
  const spec = TERMS[target.term];
  const content = detailFor(target.term, days, target.index, {
    language,
    units,
    part,
    epochs: signals.epochs,
    sleepStress: signals.sleepStress,
    calories: (d) => caloriesForDay(d, userData, weightKg, profile).estimate?.totalKcal ?? null,
    steps: (d) => stepsForDay(d, healthConnect.state.steps).steps,
    loadTargetsHidden: loadTargetsHidden(userData.pregnancyPrefs, cycle),
  });
  const day = days[target.index];
  const epochs = day === undefined ? [] : (signals.epochs.get(day.day) ?? []);
  const shown = shownFrom(target, content, content.unit === null ? null : unitText(content.unit, units, t));
  const name = partName(t, target.term, part);
  const { typical } = content;
  const showTypical = typical !== undefined && shown !== null && shown.value !== null && target.label === undefined;
  const rangeProgress = RANGE_TERMS.includes(target.term) ? buildingProgress('normalRange', days, target.index) : null;
  const last = target.index === days.length - 1;
  const label = target.label ?? (spec.window === 'night' ? t('explain.yourNight') : last ? t('explain.today') : t('explain.thatDay'));
  const caption = target.label === undefined ? captionFor(t, target, day, epochs, zoneBpm) : null;
  const choice = choiceForTerm(target.term);
  const inUse = choice === null ? null : (calculationOptions(choice, algoChoices).find((o) => o.active) ?? null);
  const basis = inUse === null ? basisKey(spec, days[target.index] ?? days[days.length - 1]) : null;
  const href = target.href === undefined ? content.href : target.href;
  const linkLabel = target.href === undefined && content.weekOf !== null ? t('detail.openWeek', { page: t(WEEK_PAGE_KEYS[content.weekOf]) }) : t('detail.open', { name });
  const level = target.level ?? content.level;

  const go = (to: Href): void => {
    onClose();
    router.push(to);
  };

  const onWhatLayout = (event: LayoutChangeEvent): void => {
    if (focus === 'whatItIs' && !dragged.current) scroll.current?.scrollTo({ y: event.nativeEvent.layout.y, animated: false });
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title={name}
      subtitle={t(termFull(target.term))}
      badge={
        level === null ? undefined : (
          <View testID="detail-level">
            <ParityBadge level={level} long />
          </View>
        )
      }
      testID="about-sheet"
      scrollRef={scroll}
      onScrollBeginDrag={() => {
        dragged.current = true;
      }}>
      {shown === null ? null : (
        <View style={{ gap: spacing.sm }} testID="about-shown">
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap' }} testID="detail-value-row">
            <View style={{ gap: 6, flexShrink: 1 }}>
              {shown.value === null ? null : (
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs }}>
                  <Num size={64} adjustsFontSizeToFit style={{ flexShrink: 1 }} testID="detail-value">
                    {shown.value}
                  </Num>
                  {shown.unit === null || shown.unit === '' ? null : (
                    <AppText variant="h2" color={colors.textMuted} style={{ fontWeight: '400', flexShrink: 0 }}>
                      {shown.unit}
                    </AppText>
                  )}
                </View>
              )}
              <AppText variant="label" muted testID="detail-label">
                {label}
              </AppText>
              {caption === null ? null : (
                <AppText variant="label" muted testID="detail-caption">
                  {caption}
                </AppText>
              )}
            </View>
            {showTypical ? (
              <Chip
                label={t(`detail.typical.${typical.status ?? 'none'}`, { low: typical.low, high: typical.high })}
                tone={typical.status === null ? 'neutral' : typical.status === 'within' ? 'positive' : 'warning'}
                testID="detail-typical"
              />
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
        </View>
      )}
      {target.facts === undefined ? null : <FactsCard facts={target.facts} />}
      {day !== undefined && content.extra === 'stageTiming' && part?.kind === 'stage' ? <StageTiming day={day} stage={part.stage} epochs={epochs} loaded={signals.loaded} /> : null}
      {day !== undefined && content.extra === 'zoneSources' && part?.kind === 'zone' ? <ZoneSources day={day} zone={part.zone} onOpen={go} /> : null}
      {day !== undefined && content.extra === 'wakeTimes' ? <WakeTimes day={day} epochs={epochs} loaded={signals.loaded} /> : null}
      {target.glossary === true ? null : content.history ? (
        <Last7Card content={content} term={target.term} part={part} name={name} noDays={days.length === 0} loaded={signals.loaded} />
      ) : content.href === null ? null : (
        <AppText variant="label" muted testID="detail-no-history">
          {t('detail.noHistory')}
        </AppText>
      )}
      <View testID="detail-what" onLayout={onWhatLayout}>
        <SectionCard title={t('detail.whatItIs')} testID="detail-what-card">
          <AppText variant="body" soft>
            {t(content.whatItIs, spec.bodyParams)}
          </AppText>
        </SectionCard>
      </View>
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
      <SectionCard title={t('detail.measured')} testID="about-level">
        <AppText variant="label" muted>
          {t(spec.method)}
        </AppText>
        {basis === null ? null : (
          <AppText variant="caption" muted testID="about-basis">
            {t('explain.basedOn', { sources: t(basis) })}
          </AppText>
        )}
      </SectionCard>
      {href === null && part?.kind !== 'zone' ? null : (
        <View style={{ flexDirection: narrow ? 'column' : 'row', gap: 10 }} testID="detail-links">
          {href === null ? null : <Button label={linkLabel} onPress={() => go(href)} testID="detail-open" style={narrow ? undefined : { flex: 1 }} />}
          {part?.kind === 'zone' ? <Button label={t('detail.zoneLimits')} variant="secondary" onPress={() => go('/you/edit')} testID="detail-zone-limits" style={narrow ? undefined : { flex: 1 }} /> : null}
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
