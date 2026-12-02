import type { ReactElement, ReactNode } from 'react';
import { View } from 'react-native';

import { formatHm } from '@/data/dailyDerived';
import { termName } from '@/data/terms';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { LOAD_DISPLAY_MAX } from '@/lib/loadDisplay';
import { AppText } from '@/ui/AppText';
import { useLayout } from '@/ui/layout';
import { fonts, useTheme } from '@/ui/theme';

import { EXAMPLE, EXAMPLE_HOURS, HOURS_PER_PAGE } from './example';
import { ExamplePills, pillScale, type Pill } from './ExamplePills';
import { ExampleRing, ringLabel } from './ExampleRing';
import { HERO_TEXT, LAST_PAGE, OWN_WEIGHT, type WelcomeFit } from './fit';

const HOUR_LABEL_WIDTH = 56;
const LABEL_JOINER = ' · ';

interface HeroProps {
  fit: WelcomeFit;
}

function HeroDate({ fit, children }: HeroProps & { children: string }): ReactElement {
  return (
    <AppText
      variant="bodyStrong"
      soft
      allowFontScaling={false}
      numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
      style={{ position: 'absolute', left: 0, right: 0, top: fit.dateTop, textAlign: 'center', fontSize: HERO_TEXT.date.size * fit.textScale, lineHeight: HERO_TEXT.date.line * fit.textScale }}>
      {children}
    </AppText>
  );
}

interface HeroFrameProps extends HeroProps {
  page: number;
  label: string;
  children: ReactNode;
}

function HeroFrame({ fit, page, label, children }: HeroFrameProps): ReactElement {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} testID={`welcome-art-${page + 1}`} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: fit.sheetTops[page] }}>
      {children}
    </View>
  );
}

interface ScoreProps extends HeroProps {
  page: number;
  example: string;
  value: number;
  unit?: string;
  label: string;
  labelParts?: readonly string[];
  spoken: string;
  color: string;
  tinted?: boolean;
  target?: { from: number; to: number };
  pills: readonly Pill[];
  hours: readonly string[];
}

function ScoreHero({ fit, page, example, value, unit, label, labelParts, spoken, color, tinted = false, target, pills, hours }: ScoreProps): ReactElement {
  const { t, language } = useT();
  const { colors, dark } = useTheme();
  const { gutter } = useLayout();
  const { score, textScale, width } = fit;
  const axis = { fontFamily: fonts.regular, fontWeight: '400', fontSize: HERO_TEXT.axis.size * textScale, lineHeight: HERO_TEXT.axis.line * textScale } as const;
  const hourWidth = width / HOURS_PER_PAGE;
  const labelWidth = HOUR_LABEL_WIDTH * textScale;
  const details = pills.map((pill) => `${pill.label} ${pill.value}`).join(', ');
  return (
    <HeroFrame fit={fit} page={page} label={t('onboarding.welcome.exampleArt', { example, score: spoken, details })}>
      <HeroDate fit={fit}>{example}</HeroDate>
      <View style={{ position: 'absolute', left: 0, right: 0, top: score.ringTop, alignItems: 'center' }}>
        <ExampleRing
          testID={`welcome-ring-${page + 1}`}
          size={score.ring}
          fraction={value / 100}
          color={color}
          value={formatNumber(value, 0, language)}
          unit={unit}
          valueColor={tinted ? color : undefined}
          label={ringLabel(labelParts ?? label.split(' '), labelParts ? LABEL_JOINER : ' ', score.ring, textScale)}
          labelColor={tinted && dark ? color : colors.textMuted}
          target={target}
        />
      </View>
      <View style={{ position: 'absolute', left: gutter, right: gutter, top: score.pillsTop }}>
        <ExamplePills testID={`welcome-pills-${page + 1}`} pills={pills} height={score.pillHeight} scale={pillScale(pills, width - 2 * gutter, textScale)} />
      </View>
      <AppText variant="caption" muted allowFontScaling={false} style={[axis, { position: 'absolute', left: gutter, top: score.chartLabelTop }]}>
        {termName('heartRate', t)}
      </AppText>
      {hours.map((hour, i) => (
        <AppText
          key={hour}
          variant="caption"
          muted
          numeric
          allowFontScaling={false}
          style={[axis, { position: 'absolute', top: score.hoursTop, left: hourWidth * (1 + 2 * i) - labelWidth / 2, width: labelWidth, textAlign: 'center' }]}>
          {hour}
        </AppText>
      ))}
    </HeroFrame>
  );
}

export function StartHero({ fit }: HeroProps): ReactElement {
  const { t } = useT();
  const { cx, cy, size } = fit.start;
  const wordmark = { fontSize: HERO_TEXT.wordmark.size * fit.textScale, lineHeight: HERO_TEXT.wordmark.line * fit.textScale, letterSpacing: -0.4 } as const;
  return (
    <>
      <AppText variant="h1" allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} testID="welcome-wordmark" style={[wordmark, { position: 'absolute', left: 0, right: 0, top: fit.wordmarkTop, textAlign: 'center', fontFamily: fonts.bold, ...OWN_WEIGHT }]}>
        Open
        <AppText variant="h1" allowFontScaling={false} style={[wordmark, { fontFamily: fonts.medium, ...OWN_WEIGHT }]}>
          Hoop
        </AppText>
      </AppText>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={t('onboarding.welcome.art')}
        testID="welcome-art-1"
        style={{ position: 'absolute', left: cx - size / 2, top: cy - size / 2, width: size, height: size }}
      />
    </>
  );
}

export function NightHero({ fit }: HeroProps): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const name = termName('sleepScore', t);
  return (
    <ScoreHero
      fit={fit}
      page={1}
      example={t('onboarding.welcome.night')}
      value={EXAMPLE.sleepScore}
      unit={t('unit.percent')}
      label={name}
      spoken={`${name} ${EXAMPLE.sleepScore}${t('unit.percent')}`}
      color={colors.metric.sleep}
      pills={[
        { label: t('onboarding.welcome.slept'), value: formatHm(EXAMPLE.sleptS) },
        { label: t('onboarding.welcome.needed'), value: formatHm(EXAMPLE.neededS) },
      ]}
      hours={EXAMPLE_HOURS.night}
    />
  );
}

export function MorningHero({ fit }: HeroProps): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const name = termName('readiness', t);
  return (
    <ScoreHero
      fit={fit}
      page={2}
      example={t('onboarding.welcome.morning')}
      value={EXAMPLE.readiness}
      unit={t('unit.percent')}
      label={name}
      spoken={`${name} ${EXAMPLE.readiness}${t('unit.percent')}`}
      color={colors.metric.readinessHigh}
      tinted
      pills={[
        { label: termName('hrv', t, true), value: `${EXAMPLE.hrvMs} ${t('unit.ms')}` },
        { label: t('onboarding.welcome.resting'), value: `${EXAMPLE.restingBpm} ${t('unit.bpm')}` },
      ]}
      hours={EXAMPLE_HOURS.morning}
    />
  );
}

export function DayHero({ fit }: HeroProps): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const name = termName('load', t);
  const ofMax = t('onboarding.welcome.ofMax', { max: LOAD_DISPLAY_MAX });
  return (
    <ScoreHero
      fit={fit}
      page={3}
      example={t('onboarding.welcome.day')}
      value={EXAMPLE.load}
      label={name}
      labelParts={[name, ofMax]}
      spoken={`${name} ${EXAMPLE.load} ${ofMax}`}
      color={colors.metric.load}
      target={{ from: EXAMPLE.targetLow / LOAD_DISPLAY_MAX, to: EXAMPLE.targetHigh / LOAD_DISPLAY_MAX }}
      pills={[
        { label: t('onboarding.welcome.target'), value: `${EXAMPLE.targetLow}–${EXAMPLE.targetHigh}` },
        { label: t('onboarding.welcome.run'), value: t('format.min', { m: EXAMPLE.runMin }) },
      ]}
      hours={EXAMPLE_HOURS.day}
    />
  );
}

export function EndHero({ fit }: HeroProps): ReactElement {
  const { t } = useT();
  return (
    <HeroFrame fit={fit} page={LAST_PAGE} label={t('onboarding.welcome.dayOneArt')}>
      <HeroDate fit={fit}>{t('onboarding.welcome.dayOne')}</HeroDate>
    </HeroFrame>
  );
}
