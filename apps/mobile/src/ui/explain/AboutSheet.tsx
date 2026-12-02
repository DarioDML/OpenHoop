import type { DayRecord, Derived, StageEpochRow } from '@openhoop/core';
import type { Href } from 'expo-router';
import { useRef, type ComponentRef, type ReactElement } from 'react';
import { Pressable, View, type LayoutChangeEvent, type ScrollView } from 'react-native';

import { stepsForDay } from '@/data/activityDerived';
import { calculationOptions, choiceForTerm } from '@/data/calculationChoice';
import { useAppData } from '@/data/context';
import { MIN_BASELINE_NIGHTS } from '@/data/derived';
import { detailFor, type DetailContent, type DetailPart } from '@/data/detailSheet';
import { caloriesForDay } from '@/data/energyDerived';
import type { MissingExplanation } from '@/data/explainMissing';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { autoFloors, customFloors, zoneRanges, zoneReference } from '@/data/profile';
import { buildingProgress } from '@/data/progress';
import { asleepFromTotals, wakeBouts } from '@/data/sleepDerived';
import { TERMS, basisKey, termFull, termName, type TermId, type TermSpec } from '@/data/terms';
import { useWeightKg } from '@/data/useWeight';
import { countKey } from '@/i18n';
import { useT, type TFunction } from '@/i18n/useT';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { formatNumber } from '@/lib/format';
import { openTab } from '@/lib/openTab';
import { temperatureIn, unitText, useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { useLayout } from '@/ui/layout';
import { Num } from '@/ui/Num';
import { levelWord } from '@/ui/levelWord';
import { ReadinessScale } from '@/ui/readiness/ReadinessScale';
import { UsualBar } from '@/ui/UsualBar';
import { usualSentence } from '@/ui/usualText';
import { Sheet } from '@/ui/Sheet';
import { stageTotalS } from '@/ui/StageSplit';
import { radius, spacing, useTheme } from '@/ui/theme';

import { detailHref, detailLinkLabel, partName } from './detailLink';
import { LONG_WAKE_S, Last7Card, SectionCard, StageTiming, WakeTimes, ZoneSources, useDetailSignals } from './DetailSections';
import { useExplain, type DetailFocus, type ExplainFacts, type ExplainShown, type ExplainTarget } from './ExplainProvider';
import { ProgressDots } from './ProgressDots';
import { CertainCard, MadeCard, termDerived } from './MadeSections';
import { missingStatus } from './whyText';

interface Props {
  target: ExplainTarget;
  missing: MissingExplanation | null;
  focus?: DetailFocus;
  onClose: () => void;
}

const RANGE_TERMS: readonly TermId[] = ['hrv', 'restingHr', 'respiratoryRate', 'spo2', 'skinTemp'];


/** What a problem report may carry about the number it came from: its name, day, calculation and coverage, never the value. */
function reportParams(metric: string, day: DayRecord, derived: Derived | null, href: Href | null): Record<string, string> {
  const params: Record<string, string> = { metric, day: day.day };
  if (derived !== null) params.calc = derived.algo;
  if (derived?.coverage !== null && derived?.coverage !== undefined) params.coverage = String(derived.coverage);
  if (typeof href === 'string') params.href = href;
  return params;
}

function FactsCard({ facts }: { facts: ExplainFacts }): ReactElement {
  const { colors } = useTheme();
  return (
    <Card style={{ gap: 0, paddingVertical: 2 }} testID="about-facts">
      {facts.heading === null ? null : (
        <AppText variant="cardTitle" style={{ paddingTop: spacing.md, paddingBottom: spacing.xs }}>
          {facts.heading}
        </AppText>
      )}
      {facts.rows.map((row, i) => {
        const divider = i < facts.rows.length - 1 ? { borderBottomWidth: 1, borderBottomColor: colors.border } : null;
        return facts.layout === 'stacked' ? (
          <View key={row.label} testID={`about-fact-${i}`} style={[{ gap: spacing.xs, paddingVertical: spacing.md }, divider]}>
            <AppText variant="label" muted>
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
  const nowS = useExplain().nowS();
  const spec = TERMS[target.term];
  const content = detailFor(target.term, days, target.index, {
    language,
    units,
    part,
    epochs: signals.epochs,
    sleepStress: signals.sleepStress,
    nightMeanHr: signals.nightMeanHr,
    current: target.current,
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
  const caption = target.label === undefined ? captionFor(t, target, day, epochs, zoneBpm) : null;
  const choice = choiceForTerm(target.term);
  const inUse = choice === null ? null : (calculationOptions(choice, algoChoices).find((o) => o.active) ?? null);
  const basis = inUse === null ? basisKey(spec, days[target.index] ?? days[days.length - 1]) : null;
  const href = detailHref(target, content);
  const isToday = day !== undefined && day.day === unixToIsoDate(nowS, deviceTzOffsetS(new Date(nowS * 1000)));
  const label = target.label ?? (spec.window === 'night' ? t('explain.yourNight') : t(isToday ? 'explain.today' : 'explain.thatDay'));
  const linkLabel = detailLinkLabel(t, target, content, name);
  const level = target.level ?? content.level;

  const go = (to: Href): void => {
    onClose();
    openTab(to);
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
                  <Num size={64} adjustsFontSizeToFit minimumFontScale={0.6} style={{ flexShrink: 1 }} testID="detail-value">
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
          </View>
          {showTypical && content.number !== null && content.band !== undefined && typical.kind === 'normal' ? (
            <UsualBar
              value={content.number}
              usual={content.band}
              limits={{ low: typical.low, high: typical.high }}
              surface={colors.sheet}
              accessibilityLabel={usualSentence(t, typical.status ?? 'within', { low: typical.low, high: typical.high })}
              testID="detail-usual"
            />
          ) : null}
          {target.term === 'readiness' && content.number !== null && target.label === undefined ? <ReadinessScale value={content.number} /> : null}
          {showTypical ? (
            <AppText variant="name" testID="detail-typical">
              {typical.kind === 'normal' && typical.status !== null
                ? usualSentence(t, typical.status, { low: typical.low, high: typical.high })
                : t(`detail.range.${typical.kind}.${typical.status ?? 'none'}`, { low: typical.low, high: typical.high })}
            </AppText>
          ) : null}
          {showTypical && typical.targetDiffers ? (
            <AppText variant="caption" muted testID="detail-target-note">
              {t(isToday ? 'detail.targetNote.today' : 'detail.targetNote.day')}
            </AppText>
          ) : null}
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
      <View testID="detail-what" onLayout={onWhatLayout}>
        <AppText variant="lead" soft testID="detail-what-card">
          {t(content.whatItIs, spec.bodyParams)}
        </AppText>
      </View>
      {target.facts === undefined ? null : <FactsCard facts={target.facts} />}
      {target.glossary === true ? null : (
        <MadeCard
          term={target.term}
          index={target.index}
          method={t(spec.method)}
          extraLines={target.madeLines}
          inUse={inUse}
          basis={inUse?.basis != null ? t(inUse.basis) : basis === null ? null : t(basis)}
          format={(value) => (content.unit === 'temperature' ? `${formatNumber(temperatureIn(value, units), 1, language)} ${unitText('temperature', units, t)}` : formatNumber(value, content.unit === 'unit.perMin' || target.term === 'spo2' ? 1 : 0, language))}
          exportFile={target.exportFile}
          onChange={choice === null ? null : () => go({ pathname: '/settings/calculation', params: { metric: choice } })}
        />
      )}
      {target.glossary === true ? null : <CertainCard term={target.term} level={level} index={target.index} notes={target.notes ?? []} night={spec.window === 'night'} />}
      {day !== undefined && content.extra === 'stageTiming' && part?.kind === 'stage' ? <StageTiming day={day} stage={part.stage} epochs={epochs} loaded={signals.loaded} /> : null}
      {day !== undefined && content.extra === 'zoneSources' && part?.kind === 'zone' ? <ZoneSources day={day} zone={part.zone} onOpen={go} /> : null}
      {day !== undefined && content.extra === 'wakeTimes' ? <WakeTimes day={day} epochs={epochs} loaded={signals.loaded} /> : null}
      {target.glossary === true ? null : content.history ? (
        <Last7Card content={content} windowDays={target.windowDays} term={target.term} part={part} name={name} noDays={days.length === 0} loaded={signals.loaded} />
      ) : content.href === null ? null : (
        <AppText variant="label" muted testID="detail-no-history">
          {t('detail.noHistory')}
        </AppText>
      )}

      {spec.lists === null ? null : (
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          {spec.lists.map((list) => (
            <Card key={list.title} style={{ flex: 1, gap: spacing.sm }}>
              <AppText variant="name">
                {t(list.title)}
              </AppText>
              <AppText variant="body" soft>
                {t(list.items)}
              </AppText>
            </Card>
          ))}
        </View>
      )}
      {target.glossary === true ? (
        <SectionCard title={t('detail.measured')} testID="about-measured">
          <AppText variant="label" muted>
            {t(spec.method)}
          </AppText>
          {level === null ? null : (
            <AppText variant="label" soft testID="detail-level">
              {`${t('level.label', { level })}: ${levelWord(t, level)}. ${t(`made.level.${level}`)}`}
            </AppText>
          )}
        </SectionCard>
      ) : null}
      {href === null && part?.kind !== 'zone' ? null : (
        <View style={{ flexDirection: narrow ? 'column' : 'row', gap: 10 }} testID="detail-links">
          {href === null ? null : <Button label={linkLabel} onPress={() => go(href)} testID="detail-open" style={narrow ? undefined : { flex: 1 }} />}
          {part?.kind === 'zone' ? <Button label={t('detail.zoneLimits')} variant="secondary" onPress={() => go('/you/edit')} testID="detail-zone-limits" style={narrow ? undefined : { flex: 1 }} /> : null}
        </View>
      )}
      <Pressable accessibilityRole="link" onPress={() => go({ pathname: '/coach', params: { term: target.term } })} testID="about-coach" style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText variant="link">
          {t('explain.askCoach')}
        </AppText>
      </Pressable>
      <Pressable accessibilityRole="link" onPress={() => go('/settings/terms')} testID="about-all-terms" style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText variant="link">{t('explain.allTerms')}</AppText>
      </Pressable>
      <Pressable accessibilityRole="link" onPress={() => go('/you/accuracy')} testID="about-accuracy" style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText variant="link">{t('made.accuracy')}</AppText>
      </Pressable>
      {day === undefined || target.glossary === true ? null : (
        <Pressable accessibilityRole="link" onPress={() => go({ pathname: '/help/report', params: reportParams(termName(target.term, t), day, termDerived(target.term, day), href) })} testID="about-report" style={{ minHeight: 44, justifyContent: 'center' }}>
          <AppText variant="link">{t('report.title')}</AppText>
        </Pressable>
      )}
    </Sheet>
  );
}
