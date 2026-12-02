import type { DayRecord } from '@openhoop/core';
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { formatWeekday } from '@/data/activityDerived';
import { formatLongDay } from '@/data/dailyDerived';
import { regularityCard, type DayRange, type RegularityCard as CardModel, type RegularityNote, type RegularityRow } from '@/data/sleepRegularity';
import { TERMS, basisKey, termFull } from '@/data/terms';
import type { Language } from '@/data/types';
import { countKey } from '@/i18n';
import { useT, type TFunction } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { MetricName } from '@/ui/explain/MetricName';
import { Icon } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { Sheet } from '@/ui/Sheet';
import { radius, spacing, useTheme } from '@/ui/theme';

import { Hatch } from './TimeInStage';

const BAR_H = 16;
const SWATCH_W = 18;
const SWATCH_H = 12;
const DAY_LABEL_W = 30;

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function weekday(day: string, language: Language): string {
  return formatWeekday(day, language, 'long');
}

function shortWeekday(day: string, language: Language): string {
  const short = formatWeekday(day, language, 'short');
  return capitalize(short.replace('.', '').slice(0, 2));
}

function dayMonth(day: string, language: Language, withMonth: boolean): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  return date.toLocaleDateString(language === 'nl' ? 'nl-NL' : 'en-GB', withMonth ? { day: 'numeric', month: 'short', timeZone: 'UTC' } : { day: 'numeric', timeZone: 'UTC' });
}

function rangeText(t: TFunction, language: Language, range: DayRange): string {
  const sameMonth = range.from.slice(0, 7) === range.to.slice(0, 7);
  return t('sleepReg.sheet.range', { from: dayMonth(range.from, language, !sameMonth), to: dayMonth(range.to, language, true) });
}

function joinDays(t: TFunction, language: Language, days: readonly string[]): string {
  const names = days.map((d) => weekday(d, language));
  if (names.length <= 1) return names[0] ?? '';
  return t('sleepReg.sheet.and', { first: names.slice(0, -1).join(', '), second: names[names.length - 1] ?? '' });
}

function noteText(t: TFunction, language: Language, note: RegularityNote): string {
  if (note.kind === 'missing') return t(note.offWrist ? 'sleepReg.note.missingOff' : 'sleepReg.note.missing', { day: capitalize(weekday(note.day, language)) });
  const [first, second] = note.causes.map((c) => t(`sleepReg.cause.${c.cause}`, { day: weekday(c.day, language) }));
  if (first === undefined) return '';
  return capitalize(second === undefined ? t('sleepReg.note.one', { first }) : t('sleepReg.note.two', { first, second }));
}

function chartLabel(t: TFunction, language: Language, model: CardModel): string {
  const empty = model.rows.filter((r) => !r.hasData).map((r) => r.day);
  if (empty.length === 0) return t('sleepReg.chartLabel');
  if (empty.length === 1) return t('sleepReg.chartLabelMissingOne', { day: weekday(empty[0] ?? '', language) });
  return t('sleepReg.chartLabelMissing', { count: empty.length });
}

function Swatch({ kind, id }: { kind: 'asleep' | 'awake' | 'missing'; id: string }): ReactElement {
  const { colors } = useTheme();
  if (kind === 'missing') {
    return (
      <View style={{ width: SWATCH_W, height: SWATCH_H, borderRadius: 3, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}>
        <Hatch id={id} color={colors.textMuted} width={SWATCH_W} height={SWATCH_H} />
      </View>
    );
  }
  return (
    <View
      style={{
        width: SWATCH_W,
        height: SWATCH_H,
        borderRadius: 3,
        backgroundColor: kind === 'asleep' ? colors.purple : colors.surfaceAlt,
        borderWidth: kind === 'awake' ? 1 : 0,
        borderColor: colors.border,
      }}
    />
  );
}

function WeekRow({ row, current, language }: { row: RegularityRow; current: boolean; language: Language }): ReactElement {
  const { colors } = useTheme();
  const label = shortWeekday(row.day, language);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 5 }} testID={`regularity-row-${row.day}`}>
      <AppText variant="caption" color={current ? colors.text : colors.textMuted} style={{ minWidth: DAY_LABEL_W }}>
        {label}
      </AppText>
      {row.hasData ? (
        <View style={{ flex: 1, height: BAR_H, borderRadius: 4, overflow: 'hidden' }}>
          {row.segments.map((s) => (
            <View
              key={`${s.kind}-${s.from}`}
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${s.from * 100}%`,
                width: `${(s.to - s.from) * 100}%`,
                borderRadius: s.kind === 'asleep' ? 4 : 0,
                backgroundColor: s.kind === 'asleep' ? colors.purple : s.kind === 'awake' ? colors.surfaceAlt : 'transparent',
                overflow: 'hidden',
              }}>
              {s.kind === 'missing' ? <Hatch id={`regularity-hatch-${row.day}-${s.from}`} color={colors.textMuted} width="100%" height={BAR_H} /> : null}
            </View>
          ))}
        </View>
      ) : (
        <View style={{ flex: 1, height: BAR_H, borderRadius: 4, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }} testID={`regularity-row-${row.day}-none`}>
          <Hatch id={`regularity-hatch-${row.day}`} color={colors.textMuted} width="100%" height={BAR_H} />
        </View>
      )}
    </View>
  );
}

function WeekChart({ model, language }: { model: CardModel; language: Language }): ReactElement {
  const { t } = useT();
  const last = model.rows[model.rows.length - 1]?.day;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={chartLabel(t, language, model)} style={{ paddingTop: 4 }} testID="regularity-week">
      {model.rows.map((row) => (
        <WeekRow key={row.day} row={row} current={row.day === last} language={language} />
      ))}
      <View style={{ flexDirection: 'row', gap: spacing.sm, paddingTop: 6 }}>
        <View style={{ minWidth: DAY_LABEL_W }} />
        <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between' }}>
          <AppText variant="caption" muted>
            {t('sleepReg.axisNoon')}
          </AppText>
          <AppText variant="caption" muted>
            {t('sleepReg.axisMidnight')}
          </AppText>
          <AppText variant="caption" muted>
            {t('sleepReg.axisNoon')}
          </AppText>
        </View>
      </View>
    </View>
  );
}

function Legend(): ReactElement {
  const { t } = useT();
  const items = [
    { kind: 'asleep', label: t('sleepReg.legend.asleep') },
    { kind: 'awake', label: t('sleepReg.legend.awake') },
    { kind: 'missing', label: t('sleepReg.legend.noData') },
  ] as const;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.sm }} testID="regularity-legend">
      {items.map((item) => (
        <View key={item.kind} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Swatch kind={item.kind} id="regularity-hatch-legend" />
          <AppText variant="caption" soft>
            {item.label}
          </AppText>
        </View>
      ))}
    </View>
  );
}

interface SheetProps {
  model: CardModel;
  day: DayRecord | undefined;
  onClose: () => void;
}

function RegularitySheet({ model, day, onClose }: SheetProps): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const basis = basisKey(TERMS.sleepRegularity, day);
  const { view } = model;
  const now = 'value' in view ? formatNumber(view.value, 0, language) : t('sleepReg.sheet.notYet');
  const shownDays = model.rows.length - model.missingDays.length;
  const nowSub =
    'value' in view
      ? model.missingDays.length > 0
        ? t('sleepReg.sheet.outOfMissing', { count: shownDays, missing: joinDays(t, language, model.missingDays) })
        : t('sleepReg.sheet.outOf', { range: rangeText(t, language, model.range) })
      : model.expectedDay === null
        ? t('sleepReg.sheet.progressPast', { have: model.have, need: model.need })
        : t('sleepReg.sheet.progress', { have: model.have, need: model.need, date: formatLongDay(model.expectedDay, language) });
  const divider = { borderBottomWidth: 1, borderBottomColor: colors.border } as const;
  const bullets = [
    { title: t('sleepReg.sheet.needTitle', { need: model.need }), body: t('sleepReg.sheet.needBody') },
    { title: t('sleepReg.sheet.missingTitle'), body: t('sleepReg.sheet.missingBody') },
  ];
  return (
    <Sheet visible onClose={onClose} title={t(TERMS.sleepRegularity.name)} subtitle={t(termFull('sleepRegularity'))} testID="regularity-sheet">
      <AppText variant="body" soft>
        {t(TERMS.sleepRegularity.body)}
      </AppText>
      <Card style={{ gap: 0, paddingVertical: 2 }}>
        <View style={[{ gap: 4, paddingVertical: 14 }, divider]}>
          <AppText variant="label" muted>
            {t('sleepReg.sheet.last7')}
          </AppText>
          <Num size={28} testID="regularity-sheet-now">
            {now}
          </Num>
          <AppText variant="caption" soft testID="regularity-sheet-now-sub">
            {nowSub}
          </AppText>
        </View>
        <View style={{ gap: 4, paddingVertical: 14 }}>
          <AppText variant="label" muted>
            {t('sleepReg.sheet.before')}
          </AppText>
          <Num size={28} testID="regularity-sheet-before">
            {model.previous === null ? t('sleepReg.notEnough') : formatNumber(model.previous, 0, language)}
          </Num>
          <AppText variant="caption" soft testID="regularity-sheet-before-sub">
            {rangeText(t, language, model.previousRange)}
          </AppText>
        </View>
      </Card>
      <AppText variant="label" soft>
        {t('sleepReg.sheet.context')}
      </AppText>
      <View>
        {bullets.map((b, i) => (
          <View key={b.title} style={[{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start', paddingVertical: spacing.md }, i === 0 ? divider : null]}>
            <View style={{ width: 8, height: 8, borderRadius: radius.pill, backgroundColor: colors.purple, marginTop: 8 }} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="bodyStrong">{b.title}</AppText>
              <AppText variant="caption" muted>
                {b.body}
              </AppText>
            </View>
          </View>
        ))}
      </View>
      {basis === null ? null : (
        <AppText variant="caption" muted style={{ paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border }} testID="regularity-sheet-basis">
          {t('explain.basedOn', { sources: t(basis) })}
        </AppText>
      )}
    </Sheet>
  );
}

interface Props {
  days: readonly DayRecord[];
  index: number;
}

export function RegularityCard({ days, index }: Props): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const model = regularityCard(days, index);
  const { view } = model;
  const needs = 'daysNeeded' in view;
  const target = { term: 'sleepRegularity' as const, index, shown: null };
  const daysNeeded = 'daysNeeded' in view ? view.daysNeeded : null;
  const needsTitle =
    daysNeeded === null || model.expectedDay === null ? t('sleepReg.notEnough') : t(countKey(daysNeeded, 'sleepReg.needsTitleOne', 'sleepReg.needsTitle'), { count: daysNeeded });
  return (
    <Card testID="card-regularity" style={{ gap: spacing.md }}>
      <MetricName
        target={target}
        variant="cardTitle"
        accessibilityLabel={t('sleepReg.about')}
        onPress={() => setOpen(true)}
        testID="regularity-name"
      />
      {'value' in view ? (
        <View style={{ gap: 10, marginTop: -4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm, flexWrap: 'wrap' }}>
            <Num size={44} testID="regularity-value">
              {formatNumber(view.value, 0, language)}
            </Num>
            <Num size={20} color={colors.textMuted}>
              {t('sleepReg.outOf')}
            </Num>
          </View>
          <AppText variant="label" soft testID="regularity-summary">
            {model.previous === null ? t('sleepReg.summary') : `${t('sleepReg.summary')} ${t('sleepReg.weekBefore', { value: formatNumber(model.previous, 0, language) })}`}
          </AppText>
          {model.note === null ? null : (
            <AppText variant="label" muted testID="regularity-note">
              {noteText(t, language, model.note)}
            </AppText>
          )}
        </View>
      ) : (
        <View style={{ gap: 10, marginTop: -4 }}>
          <AppText variant="title" testID="regularity-needs">
            {needsTitle}
          </AppText>
          <AppText variant="label" soft testID="regularity-needs-body">
            {t(model.expectedDay === null ? 'sleepReg.needsBodyPast' : 'sleepReg.needsBody', { need: model.need, have: model.have })}
          </AppText>
        </View>
      )}
      <WeekChart model={model} language={language} />
      <Legend />
      {needs && model.expectedDay !== null ? (
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start', paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border }} testID="regularity-expected">
          <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="calendar" size={20} color={colors.textMuted} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <AppText variant="bodyStrong">{t('sleepReg.expected', { date: formatLongDay(model.expectedDay, language) })}</AppText>
            <AppText variant="label" muted>
              {t('sleepReg.expectedHint')}
            </AppText>
          </View>
        </View>
      ) : null}
      {open ? <RegularitySheet model={model} day={days[index]} onClose={() => setOpen(false)} /> : null}
    </Card>
  );
}
