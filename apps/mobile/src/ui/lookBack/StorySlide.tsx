import { router } from 'expo-router';
import { memo, useMemo, useState, type ReactElement } from 'react';
import { Animated, Pressable, StyleSheet, View, type AccessibilityActionEvent, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatHm } from '@/data/dailyDerived';
import type { Slide, Story } from '@/data/lookBack/types';
import { useT } from '@/i18n/useT';
import { toDisplayLoad } from '@/lib/loadDisplay';
import { useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Icon } from '@/ui/Icon';
import { useLayout } from '@/ui/layout';
import { Num } from '@/ui/Num';
import { GradientFill } from '@/ui/Screen';
import { darkColors, maxFontScale, radius, typeScale, type Tint } from '@/ui/theme';

import { DIAL_PALETTE, MonthDials, RUN_DIAL_PALETTE } from './MonthDials';
import { ACTION_GAP, ACTION_ROW, ACTION_TOP, FOOTNOTE_GAP, HEADLINE_GAP, KIND_GAP, KIND_ROW_PAD, RECORD_ROW_PAD, SHEET_PAD, TABLE_HEAD_GAP, TABLE_ROW_PAD, TOP_BAR, STACK_GAP, NUMBER_SIZE, dialSize, storyLayout, visualMin } from './storyFit';
import { KindBar, StoryBars, StoryDots, StoryLine, chartPalette, seriesColour, type ChartPalette } from './StoryCharts';
import {
  compareRows,
  grouped,
  hoursMinutes,
  kindRows,
  longDate,
  monthInitial,
  monthOf,
  monthShortLabel,
  pinValue,
  recordRows,
  slideText,
  weekRows,
  type SlideText,
  type StoryTextContext,
} from './storyText';
import { StoryDrawContext, type StoryMotion } from './useStoryMotion';

export const TINT: Readonly<Record<Slide['kind'], Tint>> = {
  opening: 'load',
  shortOpening: 'load',
  sleep: 'sleep',
  bedtime: 'sleep',
  nights: 'sleep',
  training: 'load',
  strength: 'heart',
  run: 'heart',
  records: 'heart',
  load: 'load',
  hrv: 'recovery',
  otherWay: 'load',
  compare: 'load',
  weeks: 'load',
  sessions: 'load',
  close: 'load',
};

interface Props {
  slide: Slide;
  story: Story;
  today: string;
  index: number;
  count: number;
  onClose: () => void;
  onRestart: () => void;
  onImage?: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
  motion?: StoryMotion;
}

const CLOSE_SIZE = 48;
const PILL = 22;
const DOT = 8;
const DIM = 0.3;
const BAR_LABEL_SIZE = 18;
const VALUE_SIZE = 22;
const KIND_DOT = 10;
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

interface ProgressProps {
  index: number;
  count: number;
  onNext?: () => void;
  onPrevious?: () => void;
}

interface TextSizes {
  sub: number;
  headline: number;
  body: number;
  footnote: number;
}

const NO_SIZES: TextSizes = { sub: 0, headline: 0, body: 0, footnote: 0 };

const STEP_ACTIONS = [{ name: 'increment' }, { name: 'decrement' }];

function Progress({ index, count, onNext, onPrevious }: ProgressProps): ReactElement {
  const { t } = useT();
  const adjustable = onNext !== undefined && onPrevious !== undefined;
  const onAction = (event: AccessibilityActionEvent): void => {
    if (event.nativeEvent.actionName === 'increment') onNext?.();
    else if (event.nativeEvent.actionName === 'decrement') onPrevious?.();
  };
  return (
    <View
      accessible
      accessibilityRole={adjustable ? 'adjustable' : undefined}
      accessibilityActions={adjustable ? STEP_ACTIONS : undefined}
      onAccessibilityAction={adjustable ? onAction : undefined}
      accessibilityLabel={t('lookBack.slide.progress', { index: index + 1, count })}
      style={styles.progress}
      testID="story-progress">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.dot, i === index ? styles.pill : { opacity: DIM }]} />
      ))}
    </View>
  );
}

function highestIndex(values: readonly (number | null)[]): number {
  let best = -1;
  let at = -1;
  values.forEach((value, i) => {
    if (value !== null && value > best) {
      best = value;
      at = i;
    }
  });
  return at;
}

interface VisualProps {
  slide: Slide;
  story: Story;
  ctx: StoryTextContext;
  text: SlideText;
  height: number;
  fontScale: number;
}

function Rows({ rows, onOpen }: { rows: ReturnType<typeof recordRows>; onOpen: (day: string) => void }): ReactElement {
  const { t } = useT();
  return (
    <View testID="story-records">
      {rows.map((row, i) => (
        <Pressable
          key={`${row.day}-${row.label}`}
          accessibilityRole="button"
          accessibilityLabel={t('lookBack.visual.row', { label: row.label, detail: row.detail, value: row.value })}
          onPress={() => onOpen(row.day)}
          testID={`story-record-${i}`}
          style={[styles.recordRow, i > 0 ? styles.ruled : null]}>
          <View style={styles.recordText}>
            <AppText variant="body" color={darkColors.text} numberOfLines={1} adjustsFontSizeToFit>
              {row.label}
            </AppText>
            <AppText variant="label" color={darkColors.textMuted} numberOfLines={1} adjustsFontSizeToFit>
              {row.detail}
            </AppText>
          </View>
          <Num size={VALUE_SIZE + 2} color={darkColors.text} maxFontSizeMultiplier={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.recordValue}>
            {row.value}
          </Num>
        </Pressable>
      ))}
    </View>
  );
}

interface TableRow {
  label: string;
  earlier: string;
  current: string;
}

function Table({ head, rows, ctx }: { head: readonly [string, string]; rows: readonly TableRow[]; ctx: StoryTextContext }): ReactElement {
  return (
    <View testID="story-table">
      <View style={styles.tableHead}>
        <View style={styles.tableLabel} />
        <AppText variant="label" color={darkColors.textMuted} style={styles.tableValue}>
          {head[0]}
        </AppText>
        <AppText variant="label" color={darkColors.text} style={[styles.tableValue, styles.boldHead]}>
          {head[1]}
        </AppText>
      </View>
      {rows.map((row, i) => (
        <View
          key={row.label}
          accessible
          accessibilityLabel={ctx.t('lookBack.visual.table', { label: row.label, a: row.earlier, first: head[0], b: row.current, second: head[1] })}
          style={[styles.tableRow, styles.ruled]}>
          <AppText variant="body" color={darkColors.textSoft} style={styles.tableLabel} numberOfLines={1} adjustsFontSizeToFit>
            {row.label}
          </AppText>
          <Num size={VALUE_SIZE} color={darkColors.textMuted} maxFontSizeMultiplier={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.tableValue} testID={`story-table-${i}-earlier`}>
            {row.earlier}
          </Num>
          <Num size={VALUE_SIZE} color={darkColors.text} maxFontSizeMultiplier={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.tableValue} testID={`story-table-${i}-current`}>
            {row.current}
          </Num>
        </View>
      ))}
    </View>
  );
}

function VisualBody({ slide, story, ctx, text, height, fontScale }: VisualProps): ReactElement | null {
  const { t, language } = ctx;
  const palette = (accent: string): ChartPalette => chartPalette(accent);
  const initials = MONTHS.map((month) => monthInitial(month, language));
  switch (slide.kind) {
    case 'opening':
    case 'shortOpening':
    case 'close':
      return height > 0 ? <MonthDials dials={story.dials} palette={DIAL_PALETTE} variant="plain" size={dialSize(height, fontScale)} testID="story-dials" /> : null;
    case 'run':
      return height > 0 ? <MonthDials dials={story.dials} palette={RUN_DIAL_PALETTE} variant="run" size={dialSize(height, fontScale)} testID="story-dials" /> : null;
    case 'sleep': {
      const top = slide.longestMonth - 1;
      const value = formatHm(slide.months[top] ?? slide.meanS);
      return (
        <StoryBars
          values={slide.months}
          labels={initials}
          highlight={top}
          highlightLabel={value}
          palette={palette(darkColors.metric.sleep)}
          label={t('lookBack.visual.sleep', { month: monthOf(slide.longestMonth, story.year, language), value })}
        />
      );
    }
    case 'strength': {
      const top = highestIndex(slide.months);
      const value = grouped(slide.months[top] ?? 0, language);
      return (
        <StoryBars
          values={slide.months}
          labels={initials}
          highlight={top < 0 ? null : top}
          highlightLabel={value}
          palette={palette(darkColors.gold)}
          label={t('lookBack.visual.strength', { month: monthOf(top + 1, story.year, language), value })}
        />
      );
    }
    case 'bedtime': {
      const first = slide.points[0];
      const last = slide.points[slide.points.length - 1];
      const axis = first === undefined || last === undefined ? undefined : [monthShortLabel(Number(first.day.slice(5, 7)), language), monthShortLabel(Number(last.day.slice(5, 7)), language)];
      return (
        <StoryDots
          points={slide.points}
          palette={palette(darkColors.metric.sleep)}
          axis={axis}
          label={t('lookBack.visual.bedtime', { first: axis?.[0] ?? '', last: axis?.[1] ?? '', clock: text.number })}
        />
      );
    }
    case 'load': {
      const values = slide.weeks.map((week) => toDisplayLoad(week.mean));
      const peak = slide.weeks.findIndex((week) => week.start === slide.weekStart);
      return (
        <StoryLine
          values={values}
          endLabels={null}
          peak={peak < 0 ? null : { index: peak, label: text.number }}
          palette={palette(darkColors.metric.load)}
          axis={[monthShortLabel(1, language), monthShortLabel(7, language), monthShortLabel(12, language)]}
          label={t('lookBack.visual.load', { value: text.number, date: longDate(slide.weekStart, language) })}
        />
      );
    }
    case 'hrv': {
      const a = String(Math.round(slide.first.value));
      const b = String(Math.round(slide.last.value));
      const first = monthOf(slide.first.month, story.year, language);
      const last = monthOf(slide.last.month, story.year, language);
      return (
        <StoryLine
          values={slide.months}
          endLabels={{ first: a, last: b }}
          peak={null}
          palette={palette(darkColors.positive)}
          axis={[monthShortLabel(slide.first.month, language), monthShortLabel(slide.last.month, language)]}
          label={t('lookBack.visual.hrv', { a, b, first, last })}
        />
      );
    }
    case 'otherWay': {
      const lead = slide.items[0];
      if (lead === undefined) return null;
      const a = pinValue(lead.value, lead.first.value, language);
      const b = pinValue(lead.value, lead.last.value, language);
      return (
        <StoryLine
          values={slide.months}
          endLabels={{ first: a, last: b }}
          peak={null}
          palette={palette(darkColors.textSoft)}
          axis={[monthShortLabel(lead.first.month, language), monthShortLabel(lead.last.month, language)]}
          label={t('lookBack.visual.otherWay', { sub: text.sub, a, b })}
        />
      );
    }
    case 'nights': {
      const top = slide.nights.findIndex((night) => night.day === slide.longest.day);
      const lastIndex = slide.nights.length - 1;
      const dayOf = (i: number): string => String(Number(slide.nights[i]?.day.slice(8, 10) ?? 0));
      const labels = slide.nights.map((_, i) => (i === 0 || i === top || i === lastIndex ? dayOf(i) : ''));
      return (
        <StoryBars
          values={slide.nights.map((night) => night.asleepS)}
          labels={labels}
          highlight={top < 0 ? null : top}
          highlightLabel={formatHm(slide.longest.asleepS)}
          palette={palette(darkColors.metric.sleep)}
          label={t('lookBack.visual.nights', { longest: hoursMinutes(t, slide.longest.asleepS), date: dayOf(top < 0 ? 0 : top) })}
        />
      );
    }
    case 'training':
    case 'sessions':
      return <Kinds kinds={slide.kinds} ctx={ctx} />;
    case 'records':
      return <Rows rows={recordRows(slide, ctx)} onOpen={(day) => router.push(`/day/${day}`)} />;
    case 'compare':
      return <Table head={[String(slide.earlier), String(story.year)]} rows={compareRows(slide, ctx)} ctx={ctx} />;
    case 'weeks':
      return (
        <Table
          head={[t('lookBack.weeks.column', { n: slide.first.index }), t('lookBack.weeks.column', { n: slide.latest.index })]}
          rows={weekRows(slide, ctx).map((row) => ({ label: row.label, earlier: row.first, current: row.latest }))}
          ctx={ctx}
        />
      );
  }
}

const Visual = memo(VisualBody);

function Kinds({ kinds, ctx }: { kinds: Extract<Slide, { kind: 'training' }>['kinds']; ctx: StoryTextContext }): ReactElement {
  const palette = chartPalette(darkColors.metric.load);
  const rows = kindRows(kinds, ctx);
  return (
    <View testID="story-kinds">
      <KindBar kinds={kinds} palette={palette} label={ctx.t('lookBack.visual.kinds', { list: rows.map((row) => `${row.label} ${row.hours}`).join(', ') })} />
      <View style={styles.legend}>
        {rows.map((row, i) => (
          <View key={row.kind} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: seriesColour(palette, i) }]} />
            <AppText variant="body" color={darkColors.textSoft} numberOfLines={1} adjustsFontSizeToFit style={styles.legendName}>
              {row.label}
            </AppText>
            <Num size={BAR_LABEL_SIZE} color={darkColors.text} maxFontSizeMultiplier={1}>
              {row.hours}
            </Num>
          </View>
        ))}
      </View>
    </View>
  );
}

function Button({ label, onPress, solid, filled = false, testID }: { label: string; onPress: () => void; solid: boolean; filled?: boolean; testID: string }): ReactElement {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      testID={testID}
      style={[styles.button, filled ? { backgroundColor: darkColors.text } : solid ? { backgroundColor: darkColors.surfaceAlt } : { borderColor: darkColors.borderStrong, borderWidth: 1 }]}>
      <AppText variant="action" color={filled ? darkColors.background : darkColors.text} numberOfLines={1} adjustsFontSizeToFit>
        {label}
      </AppText>
    </Pressable>
  );
}

function SlideBody({ slide, story, today, index, count, onClose, onRestart, onImage, onNext, onPrevious, motion }: Props): ReactElement {
  const { t, language } = useT();
  const units = useUnits();
  const insets = useSafeAreaInsets();
  const { gutter, fontScale, width } = useLayout();
  const [visualHeight, setVisualHeight] = useState(0);
  const [frameHeight, setFrameHeight] = useState(0);
  const [held, setHeld] = useState<{ key: string; sizes: TextSizes }>({ key: '', sizes: NO_SIZES });
  const sizeKey = `${slide.kind}-${index}-${width}-${fontScale}`;
  const sizes = held.key === sizeKey ? held.sizes : NO_SIZES;
  const ctx = useMemo<StoryTextContext>(() => ({ t, language, units, today }), [t, language, units, today]);
  const text = useMemo(() => slideText(slide, story, ctx), [slide, story, ctx]);
  const onVisualLayout = (event: LayoutChangeEvent): void => setVisualHeight(event.nativeEvent.layout.height);
  const onFrameLayout = (event: LayoutChangeEvent): void => setFrameHeight(event.nativeEvent.layout.height);
  const measure = (part: keyof TextSizes) => (event: LayoutChangeEvent): void => {
    const height = event.nativeEvent.layout.height;
    setHeld((was) => {
      const base = was.key === sizeKey ? was.sizes : NO_SIZES;
      return base[part] === height && was.key === sizeKey ? was : { key: sizeKey, sizes: { ...base, [part]: height } };
    });
  };
  const hasBody = text.body !== '';
  const hasFootnote = text.footnote !== null;
  const known = frameHeight > 0 && sizes.sub > 0 && sizes.headline > 0 && (!hasBody || sizes.body > 0) && (!hasFootnote || sizes.footnote > 0);
  const lead = Math.ceil(typeScale.lead.lineHeight * Math.min(fontScale, maxFontScale.lead));
  const layout = known
    ? storyLayout(
        { width, height: frameHeight, top: insets.top, bottom: insets.bottom, fontScale },
        {
          headline: sizes.headline,
          body: hasBody ? HEADLINE_GAP + sizes.body : 0,
          footnote: hasFootnote ? FOOTNOTE_GAP + sizes.footnote : 0,
          actions: slide.kind === 'close' ? 2 * ACTION_ROW + ACTION_GAP : 0,
          subLines: Math.max(1, Math.round(sizes.sub / lead)),
          minimum: visualMin(slide, fontScale),
        },
      )
    : null;
  const numberSize = layout?.numberSize ?? NUMBER_SIZE;
  const showBody = hasBody && (layout?.showBody ?? true);
  const showFootnote = hasFootnote && (layout?.showFootnote ?? true);
  const clipped = layout !== null && layout.visual < visualMin(slide, fontScale);
  return (
    <View style={styles.root} onLayout={onFrameLayout} testID={`story-slide-${slide.kind}`}>
      <GradientFill from={darkColors.tint[TINT[slide.kind]]} to={darkColors.background} stop={0.6} id={`story-tint-${slide.kind}`} />
      <View style={[styles.topBar, { marginTop: insets.top, paddingHorizontal: gutter }]}>
        <Progress index={index} count={count} onNext={onNext} onPrevious={onPrevious} />
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={onClose} style={styles.close} testID="story-close">
          <Icon name="close" size={24} color={darkColors.text} />
        </Pressable>
      </View>
      <View style={[styles.head, { paddingHorizontal: gutter }]}>
        <AppText variant="ringLabel" color={darkColors.textSoft} testID="story-kicker">
          {text.kicker}
        </AppText>
        <Animated.View style={motion?.number}>
          <Num size={numberSize} maxFontSizeMultiplier={1} color={darkColors.text} unit={text.unit ?? undefined} adjustsFontSizeToFit minimumFontScale={0.5} testID="story-number">
            {text.number}
          </Num>
        </Animated.View>
        <AppText variant="lead" color={darkColors.textSoft} onLayout={measure('sub')} testID="story-sub">
          {text.sub}
        </AppText>
      </View>
      <View style={[styles.visual, { paddingHorizontal: gutter }]} onLayout={onVisualLayout} testID="story-visual">
        <Animated.View style={[styles.pictureFill, clipped ? styles.pictureTop : null, motion?.reduce === true ? motion.number : undefined]}>
          <Visual slide={slide} story={story} ctx={ctx} text={text} height={visualHeight} fontScale={fontScale} />
        </Animated.View>
      </View>
      <Animated.View style={[styles.sheet, { paddingHorizontal: gutter, paddingBottom: Math.max(SHEET_PAD, insets.bottom) }, motion?.text]}>
        <AppText variant="h1" color={darkColors.text} accessibilityRole="header" textBreakStrategy="simple" onLayout={measure('headline')} testID="story-headline">
          {text.headline}
        </AppText>
        {showBody ? (
          <AppText variant="lead" color={darkColors.textSoft} style={styles.body} onLayout={measure('body')} testID="story-body">
            {text.body}
          </AppText>
        ) : null}
        {showFootnote ? (
          <AppText variant="label" color={darkColors.textMuted} style={styles.footnote} onLayout={measure('footnote')} testID="story-footnote">
            {text.footnote}
          </AppText>
        ) : null}
        {slide.kind === 'close' ? (
          <View style={styles.actions}>
            {onImage === undefined ? null : <Button label={t('lookBack.image.title')} onPress={onImage} solid={false} filled testID="story-image" />}
            <View style={styles.actionRow}>
              <Button label={t('lookBack.close.again')} onPress={onRestart} solid testID="story-again" />
              <Button label={t('common.done')} onPress={onClose} solid={false} testID="story-done" />
            </View>
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

export function StorySlide(props: Props): ReactElement {
  return (
    <StoryDrawContext.Provider value={props.motion === undefined || props.motion.reduce ? null : props.motion.draw}>
      <SlideBody {...props} />
    </StoryDrawContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: darkColors.background },
  topBar: { height: TOP_BAR, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: DOT, height: DOT, borderRadius: radius.pill, backgroundColor: darkColors.text },
  pill: { width: PILL },
  close: { width: CLOSE_SIZE, height: CLOSE_SIZE, alignItems: 'center', justifyContent: 'center', marginRight: -(CLOSE_SIZE - 24) / 2 },
  head: { alignItems: 'flex-start' },
  pictureFill: { flex: 1, justifyContent: 'center' },
  pictureTop: { justifyContent: 'flex-start' },
  visual: { flex: 1, minHeight: 0, overflow: 'hidden', paddingTop: STACK_GAP / 2, paddingBottom: STACK_GAP / 2, justifyContent: 'center' },
  sheet: { paddingTop: SHEET_PAD, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, backgroundColor: darkColors.sheet },
  body: { marginTop: HEADLINE_GAP },
  footnote: { marginTop: FOOTNOTE_GAP },
  actions: { gap: ACTION_GAP, marginTop: ACTION_TOP },
  actionRow: { flexDirection: 'row', gap: 12 },
  button: { flex: 1, minHeight: ACTION_ROW, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  recordRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: RECORD_ROW_PAD / 2, gap: 12 },
  recordText: { flex: 1, minWidth: 0 },
  recordValue: { textAlign: 'right' },
  ruled: { borderTopWidth: 1, borderTopColor: darkColors.border },
  tableHead: { flexDirection: 'row', alignItems: 'center', marginBottom: TABLE_HEAD_GAP },
  tableRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: TABLE_ROW_PAD / 2 },
  tableLabel: { flex: 1.4, minWidth: 0 },
  tableValue: { flex: 1, textAlign: 'right' },
  boldHead: { fontWeight: '700' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', marginTop: KIND_GAP },
  legendItem: { width: '50%', flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: KIND_ROW_PAD / 2, paddingRight: 8 },
  legendDot: { width: KIND_DOT, height: KIND_DOT, borderRadius: 3 },
  legendName: { flex: 1, minWidth: 0 },
});
