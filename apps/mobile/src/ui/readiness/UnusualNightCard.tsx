import type { OffNightSignal } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { OFF_NIGHT_TRACK_SPREADS, OFF_NIGHT_USUAL_SPREADS, offNightView, type OffNightRow, type OffNightView } from '@/data/recoveryFlags';
import type { Language } from '@/data/types';
import type { TranslationKey } from '@/i18n';
import { useT, type TFunction } from '@/i18n/useT';
import { formatNumber, formatSigned } from '@/lib/format';
import type { Units } from '@/data/types';
import { termName } from '@/data/terms';
import { temperatureDeltaIn, temperatureUnit, useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import type { ExplainFacts, ExplainTarget } from '@/ui/explain/ExplainProvider';
import { MetricName } from '@/ui/explain/MetricName';
import { Icon, type IconName } from '@/ui/Icon';
import { useLayout } from '@/ui/layout';
import { Num } from '@/ui/Num';
import { radius, spacing, useTheme } from '@/ui/theme';

interface Props {
  days: readonly DayRecord[];
  index: number;
  testID: string;
}

interface SignalFormat {
  icon: IconName;
  inline: TranslationKey;
  decimals: number;
  signed: boolean;
  unit: (t: TFunction, units: Units) => string;
  scale: (value: number, units: Units) => number;
}

const SIGNALS: Readonly<Record<OffNightSignal, SignalFormat>> = {
  restingHr: { icon: 'heart', inline: 'offNight.inline.restingHr', decimals: 0, signed: false, unit: (t) => t('unit.bpm'), scale: (v) => v },
  respiratory: { icon: 'lungs', inline: 'offNight.inline.respiratory', decimals: 1, signed: false, unit: (t) => t('unit.perMin'), scale: (v) => v },
  skinTemp: { icon: 'thermometer', inline: 'offNight.inline.skinTemp', decimals: 1, signed: true, unit: (_, units) => temperatureUnit(units), scale: (v, units) => temperatureDeltaIn(v, units) },
  lnRmssd: { icon: 'pulse', inline: 'offNight.inline.lnRmssd', decimals: 0, signed: false, unit: (t) => t('unit.ms'), scale: (v) => v },
};

const BAND_LEFT = (OFF_NIGHT_TRACK_SPREADS - OFF_NIGHT_USUAL_SPREADS) / (2 * OFF_NIGHT_TRACK_SPREADS);
const BAND_WIDTH = OFF_NIGHT_USUAL_SPREADS / OFF_NIGHT_TRACK_SPREADS;

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function joined(t: TFunction, names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return t('offNightCard.and', { first: names.slice(0, -1).join(', '), last: names[names.length - 1] ?? '' });
}

interface Shown {
  value: string;
  low: string;
  high: string;
  delta: string;
  unit: string;
}

function shownOf(row: OffNightRow, t: TFunction, language: Language, units: Units): Shown | null {
  if (row.usualLow === null || row.usualHigh === null) return null;
  const f = SIGNALS[row.signal];
  const number = (v: number): string => (f.signed ? formatSigned(f.scale(v, units), f.decimals, language) : formatNumber(f.scale(v, units), f.decimals, language));
  return {
    value: row.value === null ? '' : number(row.value),
    low: number(row.usualLow),
    high: number(row.usualHigh),
    delta: row.delta === null ? '' : formatSigned(f.scale(row.delta, units), f.decimals, language),
    unit: f.unit(t, units),
  };
}

function detailOf(row: OffNightRow, shown: Shown | null, t: TFunction): string {
  if (row.status === 'missing') return row.reason === 'low-coverage' ? t('offNightCard.missingThin') : t('offNightCard.missingNone');
  if (row.status === 'unrated' || shown === null) return t('offNightCard.unrated');
  const key = SIGNALS[row.signal].signed ? 'offNightCard.detailSigned' : 'offNightCard.detail';
  return t(key, { value: `${shown.value} ${shown.unit}`, low: shown.low, high: shown.high });
}

function factsOf(view: OffNightView, t: TFunction, language: Language, units: Units): ExplainFacts {
  return {
    heading: t('offNightSheet.lastNight'),
    layout: 'inline',
    rows: view.rows.map((row) => {
      const shown = shownOf(row, t, language, units);
      const label = t(row.label);
      if (row.status === 'missing') return { label, value: '', caption: row.reason === 'low-coverage' ? t('offNightSheet.missingThin') : t('offNightCard.notRecorded') };
      if (shown === null) return { label, value: '', caption: t('offNightCard.notRated') };
      const signed = SIGNALS[row.signal].signed;
      const caption = t(signed ? 'offNightSheet.usualSigned' : 'offNightSheet.usual', { low: shown.low, high: shown.high, unit: shown.unit });
      return { label, value: row.signal === 'respiratory' ? shown.value : `${shown.value} ${shown.unit}`, caption };
    }),
  };
}

function headlineOf(view: OffNightView, t: TFunction): string {
  if (view.level === 'first') return t('offNightCard.headline', { outside: view.outside, compared: view.compared });
  return view.run > 2 ? t('offNightCard.repeatMany', { count: view.run }) : t('offNightCard.repeat');
}

function subOf(view: OffNightView, t: TFunction): string {
  if (view.level === 'repeat') {
    const names = view.signals.map((s) => t(SIGNALS[s.signal].inline));
    return sentence(t(view.allRose ? 'offNightCard.subRose' : 'offNightCard.subOutside', { names: joined(t, names) }));
  }
  const missing = view.rows.filter((r) => r.status === 'missing').map((r) => t(SIGNALS[r.signal].inline));
  if (missing.length === 0) return t('offNightCard.sub');
  return sentence(t(missing.length === 1 ? 'offNightCard.subMissingOne' : 'offNightCard.subMissing', { names: joined(t, missing), count: view.compared }));
}

function SignalRow({ row, testID }: { row: OffNightRow; testID: string }): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const units = useUnits();
  const { narrow } = useLayout();
  const shown = shownOf(row, t, language, units);
  const outside = row.status === 'outside';
  const quiet = row.status !== 'outside';
  const id = `${testID}-${row.signal}`;
  const status =
    row.status === 'outside' && shown !== null ? (
      <Num size={24} unit={shown.unit} unitSize={12} unitColor={colors.textMuted} style={{ flexShrink: 0 }} testID={`${id}-delta`}>
        {shown.delta}
      </Num>
    ) : (
      <AppText variant="label" muted style={{ flexShrink: 0 }} testID={`${id}-status`}>
        {row.status === 'within' ? t('offNightCard.within') : row.status === 'missing' ? t('offNightCard.notRecorded') : t('offNightCard.notRated')}
      </AppText>
    );
  const detail = detailOf(row, shown, t);
  return (
    <View testID={id} style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start', paddingVertical: 14, borderTopWidth: 1, borderTopColor: colors.border }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={SIGNALS[row.signal].icon} size={20} color={outside ? colors.text : colors.textMuted} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: spacing.sm }}>
        <View testID={`${id}-head`} style={{ flexDirection: 'row', flexWrap: narrow ? 'wrap' : 'nowrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: spacing.sm }}>
          <AppText variant="bodyStrong" color={quiet ? colors.textSoft : colors.text} style={{ flexShrink: 1 }}>
            {t(row.label)}
          </AppText>
          {status}
        </View>
        {row.dot === null ? null : (
          <View
            testID={`${id}-track`}
            accessible
            accessibilityRole="image"
            accessibilityLabel={detail}
            style={{ height: 8, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, marginVertical: 4 }}>
            <View style={{ position: 'absolute', top: 0, bottom: 0, left: `${BAND_LEFT * 100}%`, width: `${BAND_WIDTH * 100}%`, borderRadius: radius.pill, backgroundColor: colors.textFaint }} />
            <View
              style={{
                position: 'absolute',
                top: -4,
                left: `${row.dot * 100}%`,
                width: 16,
                height: 16,
                marginLeft: -8,
                borderRadius: radius.pill,
                backgroundColor: outside ? colors.text : colors.textMuted,
                borderWidth: 2,
                borderColor: colors.surface,
              }}
            />
          </View>
        )}
        <AppText variant="caption" muted testID={`${id}-detail`}>
          {detail}
        </AppText>
      </View>
    </View>
  );
}

export function UnusualNightCard({ days, index, testID }: Props): ReactElement | null {
  const { t, language } = useT();
  const { colors } = useTheme();
  const units = useUnits();
  const view = offNightView(days, index);
  if (view === null) return null;
  const target: ExplainTarget = { term: 'offNight', index, shown: null, facts: factsOf(view, t, language, units) };
  return (
    <Card testID={testID} style={{ gap: 10, paddingBottom: spacing.xs }}>
      <View style={{ alignSelf: 'flex-start' }}>
        <MetricName target={target} label={termName('offNight', t)} variant="cardTitle" testID={`${testID}-name`} />
      </View>
      <AppText variant="title" style={{ marginTop: -4 }} testID={`${testID}-headline`}>
        {headlineOf(view, t)}
      </AppText>
      <AppText variant="label" soft testID={`${testID}-sub`}>
        {subOf(view, t)}
      </AppText>
      <View style={{ marginTop: 4 }}>
        {view.rows.map((row) => (
          <SignalRow key={row.signal} row={row} testID={testID} />
        ))}
      </View>
      <AppText variant="label" soft testID={`${testID}-foot`} style={{ paddingVertical: 14, borderTopWidth: 1, borderTopColor: colors.border }}>
        {view.level === 'first' ? t('offNightCard.foot') : view.run > 2 ? t('offNightCard.footRepeatMany', { count: view.run }) : t('offNightCard.footRepeat')}
      </AppText>
    </Card>
  );
}
