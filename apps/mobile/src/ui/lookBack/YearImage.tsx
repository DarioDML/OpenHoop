import { forwardRef, type ReactElement } from 'react';
import { PixelRatio, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { IMAGE_PIXELS, IMAGE_VIEW, type FactKind, type ImageFormat } from '@/data/lookBack/imageFacts';
import type { Story } from '@/data/lookBack/types';
import type { CardHandle } from '@/data/shareImage';
import { useT } from '@/i18n/useT';
import { darkColors, fonts } from '@/ui/theme';

import { factText } from './imageText';
import { DIAL_PALETTE, MonthDials, type FixedDialText } from './MonthDials';
import { longDate } from './storyText';

interface Props {
  story: Story;
  format: ImageFormat;
  facts: readonly FactKind[];
  dials: boolean;
  dates: boolean;
}

const BASE_WIDTH = 360;

interface Metrics {
  pad: number;
  top: number;
  kicker: number;
  line: number;
  number: number;
  caption: number;
  factGap: number;
  dial: number;
  perRow: number;
  fixed: FixedDialText;
  footer: number;
  footnote: number;
}

const STORY: Metrics = { pad: 28, top: 36, kicker: 12, line: 14, number: 64, caption: 16, factGap: 14, dial: 47, perRow: 6, fixed: { count: 18, month: 14, legend: 13 }, footer: 14, footnote: 11 };
const SQUARE: Metrics = { pad: 20, top: 20, kicker: 11, line: 12, number: 44, caption: 11, factGap: 12, dial: 23, perRow: 12, fixed: { count: 9.5, month: 9, legend: 11 }, footer: 12, footnote: 9 };

export const YearImage = forwardRef<CardHandle, Props>(function YearImage({ story, format, facts, dials, dates }, ref): ReactElement {
  const { t, language } = useT();
  const preview = IMAGE_VIEW[format];
  const ratio = PixelRatio.get();
  const view = { width: IMAGE_PIXELS[format].width / ratio, height: IMAGE_PIXELS[format].height / ratio };
  const u = view.width / BASE_WIDTH;
  const m = format === 'story' ? STORY : SQUARE;
  const band = story.source === 'band';
  const shown = story.facts.filter((fact) => facts.includes(fact.kind));
  const px = (value: number): number => value * u;
  const fixed: FixedDialText = { count: px(m.fixed.count), month: px(m.fixed.month), legend: px(m.fixed.legend) };
  const text = (size: number, extra: object = {}) => ({ fontFamily: fonts.regular, fontSize: px(size), lineHeight: px(size * 1.3), color: darkColors.textSoft, ...extra });
  const row = format === 'square';
  return (
    <View testID="year-image-preview" style={{ width: preview.width, height: preview.height, overflow: 'hidden' }}>
      <View
        testID="year-image-scaler"
        style={{
          position: 'absolute',
          width: view.width,
          height: view.height,
          left: -(view.width - preview.width) / 2,
          top: -(view.height - preview.height) / 2,
          transform: [{ scale: preview.width / view.width }],
        }}>
        <View ref={ref} collapsable={false} testID="year-image" style={{ width: view.width, height: view.height, backgroundColor: darkColors.background, overflow: 'hidden' }}>
          <Svg width={view.width} height={view.height} style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id="year-image-bg" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={darkColors.tint.load} />
                <Stop offset="0.6" stopColor={darkColors.background} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width={view.width} height={view.height} fill="url(#year-image-bg)" />
          </Svg>
          <View style={{ flex: 1, paddingHorizontal: px(m.pad), paddingTop: px(m.top), paddingBottom: px(m.pad) }}>
            <Text allowFontScaling={false} testID="year-image-kicker" style={text(m.kicker, { fontFamily: fonts.semibold, letterSpacing: px(1.7), textTransform: 'uppercase', color: darkColors.textSoft })}>
              {t('lookBack.image.kicker', { year: story.year })}
            </Text>
            <Text allowFontScaling={false} testID="year-image-days" style={text(m.line)}>
              {t(band ? 'lookBack.image.days.band' : 'lookBack.image.days.measured', { days: story.measured })}
            </Text>
            {dates ? (
              <Text allowFontScaling={false} testID="year-image-dates" style={text(m.line)}>
                {t('lookBack.image.dates.range', { first: longDate(story.firstDay, language), last: longDate(story.lastDay, language) })}
              </Text>
            ) : null}
            <View style={{ flexDirection: row ? 'row' : 'column', gap: px(m.factGap), marginTop: px(m.factGap) }}>
              {shown.map((fact) => {
                const copy = factText(fact, t, language, band);
                return (
                  <View key={fact.kind} testID={`year-image-fact-${fact.kind}`} style={{ flex: row ? 1 : undefined }}>
                    <Text allowFontScaling={false} testID={`year-image-fact-${fact.kind}-number`} style={{ fontFamily: fonts.numeric, fontSize: px(m.number), lineHeight: px(m.number * 1.05), color: darkColors.text, includeFontPadding: false }}>
                      {copy.number}
                      {copy.unit === null ? null : <Text style={{ fontFamily: fonts.numericMedium, fontSize: px(m.number * 0.42) }}>{` ${copy.unit}`}</Text>}
                    </Text>
                    <Text allowFontScaling={false} testID={`year-image-fact-${fact.kind}-caption`} style={text(m.caption, { color: darkColors.text })}>
                      {copy.caption}
                    </Text>
                  </View>
                );
              })}
            </View>
            <View style={{ flex: 1 }} />
            {dials ? (
              <MonthDials dials={story.dials} palette={DIAL_PALETTE} variant="plain" size={px(m.dial)} testID="year-image-dials" perRow={m.perRow} fixed={fixed} legend={t(band ? 'lookBack.image.dialsTitle.band' : 'lookBack.dials.legend')} />
            ) : null}
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: darkColors.border, marginTop: px(m.factGap), marginBottom: px(m.factGap * 0.7) }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text allowFontScaling={false} style={text(m.footer, { fontFamily: fonts.bold, color: darkColors.text })}>
                OpenHoop
              </Text>
              <View>
                <Text allowFontScaling={false} style={text(m.footnote, { textAlign: 'right' })}>
                  {t('lookBack.image.footer.open')}
                </Text>
                <Text allowFontScaling={false} style={text(m.footnote, { textAlign: 'right' })}>
                  {t('lookBack.image.footer.phone')}
                </Text>
              </View>
            </View>
          </View>
        </View>
      </View>
    </View>
  );
});
