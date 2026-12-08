import type { ReactNode } from 'react';
import { FlexWidget, OverlapWidget, SvgWidget, TextWidget, type HexColor, type WidgetRepresentation } from 'react-native-android-widget';

import { iconSvg, ringSvg, type WidgetFoot, type WidgetIcon, type WidgetLine, type WidgetName, type WidgetTone, type WidgetView } from '@/lib/widgetSnapshot';
import { darkColors, lightColors, type ColorTokens } from '@/ui/theme';

type Mode = 'light' | 'dark';

const NUMBER_FONT = 'BarlowCondensed_700Bold';
const FALLBACK: HexColor = '#808080';

function isHexColor(value: string): value is HexColor {
  return /^#[0-9A-Fa-f]{6}$/.test(value);
}

function hex(value: string): HexColor {
  return isHexColor(value) ? value : FALLBACK;
}

interface Palette {
  background: HexColor;
  text: HexColor;
  muted: HexColor;
  soft: HexColor;
  track: HexColor;
  tile: HexColor;
  tone: (tone: WidgetTone) => HexColor;
}

function palette(mode: Mode): Palette {
  const colors: ColorTokens = mode === 'dark' ? darkColors : lightColors;
  const tones: Record<WidgetTone, string> = {
    text: colors.text,
    muted: colors.textMuted,
    warning: colors.warning,
    positive: colors.positive,
    negative: colors.negative,
    sleep: colors.metric.sleep,
    load: colors.metric.load,
    readinessHigh: colors.metric.readinessHigh,
    readinessMid: colors.metric.readinessMid,
    readinessLow: colors.metric.readinessLow,
  };
  return {
    background: hex(colors.surface),
    text: hex(colors.text),
    muted: hex(colors.textMuted),
    soft: hex(colors.textSoft),
    track: hex(colors.ringTrack),
    tile: hex(colors.surfaceAlt),
    tone: (tone) => hex(tones[tone]),
  };
}

function Score({ line, colors, compact }: { line: WidgetLine; colors: Palette; compact: boolean }) {
  return (
    <FlexWidget
      style={{
        flexDirection: compact ? 'row' : 'column',
        alignItems: compact ? 'center' : 'flex-start',
        justifyContent: 'space-between',
        width: 'match_parent',
        flex: compact ? 0 : 1,
      }}>
      <TextWidget text={line.label} style={{ fontSize: 12, color: colors.muted }} maxLines={1} truncate="END" />
      <FlexWidget style={{ flexDirection: 'column', alignItems: compact ? 'flex-end' : 'flex-start' }}>
        <TextWidget text={line.value} style={{ fontSize: compact ? 20 : 30, fontFamily: NUMBER_FONT, color: colors.tone(line.tone) }} maxLines={1} />
        {line.note === null ? null : <TextWidget text={line.note} style={{ fontSize: 10, color: colors.muted }} maxLines={compact ? 1 : 2} truncate="END" />}
      </FlexWidget>
    </FlexWidget>
  );
}

function Footer({ text, stale, colors }: { text: string; stale: boolean; colors: Palette }) {
  return <TextWidget text={text} style={{ fontSize: 11, color: stale ? colors.tone('warning') : colors.muted }} maxLines={1} truncate="END" />;
}

function Message({ view, colors }: { view: Extract<WidgetView, { kind: 'message' }>; colors: Palette }) {
  return (
    <FlexWidget style={{ flexDirection: 'column', flexGap: 4 }}>
      <TextWidget text={view.title} style={{ fontSize: 14, fontWeight: '600', color: colors.text }} maxLines={2} truncate="END" />
      <TextWidget text={view.body} style={{ fontSize: 12, color: colors.muted }} maxLines={3} truncate="END" />
    </FlexWidget>
  );
}

function Shell({ view, colors, children }: { view: WidgetView; colors: Palette; children: ReactNode }) {
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      accessibilityLabel={view.label}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: 12,
        borderRadius: 20,
        backgroundColor: colors.background,
      }}>
      {children}
    </FlexWidget>
  );
}

export function ScoresWidget({ view, mode }: { view: WidgetView; mode: Mode }) {
  const colors = palette(mode);
  if (view.kind === 'message') {
    return (
      <Shell view={view} colors={colors}>
        <Message view={view} colors={colors} />
      </Shell>
    );
  }
  return (
    <Shell view={view} colors={colors}>
      <FlexWidget style={{ flexDirection: 'column', width: 'match_parent', height: 'match_parent', justifyContent: 'space-between' }}>
        {view.scores.map((line) => (
          <Score key={line.key} line={line} colors={colors} compact />
        ))}
        <Footer text={view.age} stale={view.stale} colors={colors} />
      </FlexWidget>
    </Shell>
  );
}

export function OverviewWidget({ view, mode }: { view: WidgetView; mode: Mode }) {
  const colors = palette(mode);
  if (view.kind === 'message') {
    return (
      <Shell view={view} colors={colors}>
        <Message view={view} colors={colors} />
      </Shell>
    );
  }
  return (
    <Shell view={view} colors={colors}>
      <FlexWidget style={{ flexDirection: 'column', width: 'match_parent', height: 'match_parent', justifyContent: 'space-between' }}>
        <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', flexGap: 8 }}>
          {view.scores.map((line) => (
            <Score key={line.key} line={line} colors={colors} compact={false} />
          ))}
        </FlexWidget>
        <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', flexGap: 12 }}>
          {view.vitals.map((line) => (
            <TextWidget
              key={line.key}
              text={`${line.label} ${line.note ?? line.value}`}
              style={{ fontSize: 12, color: line.note === null ? colors.text : colors.muted }}
              maxLines={1}
              truncate="END"
            />
          ))}
        </FlexWidget>
        <Footer text={view.age} stale={view.stale} colors={colors} />
      </FlexWidget>
    </Shell>
  );
}

export function ReadinessWidget({ view, mode }: { view: WidgetView; mode: Mode }) {
  const colors = palette(mode);
  if (view.kind === 'message') {
    return (
      <Shell view={view} colors={colors}>
        <Message view={view} colors={colors} />
      </Shell>
    );
  }
  const readiness = view.scores[0];
  return (
    <Shell view={view} colors={colors}>
      <FlexWidget style={{ flexDirection: 'column', width: 'match_parent', height: 'match_parent', justifyContent: 'space-between' }}>
        <TextWidget text={readiness.label.toUpperCase()} style={{ fontSize: 11, letterSpacing: 0.15, fontWeight: '600', color: colors.muted }} maxLines={1} truncate="END" />
        <FlexWidget style={{ flexDirection: 'column' }}>
          <TextWidget text={readiness.value} style={{ fontSize: 52, fontFamily: NUMBER_FONT, color: colors.tone(readiness.tone) }} maxLines={1} />
          {readiness.note === null ? null : <TextWidget text={readiness.note} style={{ fontSize: 11, color: colors.muted }} maxLines={2} truncate="END" />}
        </FlexWidget>
        <Footer text={view.age} stale={view.stale} colors={colors} />
      </FlexWidget>
    </Shell>
  );
}

const RING = 64;

function RingScore({ line, colors }: { line: WidgetLine; colors: Palette }) {
  return (
    <FlexWidget style={{ flexDirection: 'column', alignItems: 'center', flex: 1, flexGap: 6 }}>
      <OverlapWidget style={{ width: RING, height: RING }}>
        <SvgWidget svg={ringSvg(line.fraction, colors.tone(line.tone), colors.track, RING, 6)} style={{ width: RING, height: RING }} />
        <FlexWidget style={{ width: RING, height: RING, alignItems: 'center', justifyContent: 'center' }}>
          <TextWidget text={line.value} style={{ fontSize: 20, fontFamily: NUMBER_FONT, color: line.value === '–' ? colors.muted : colors.text }} maxLines={1} />
        </FlexWidget>
      </OverlapWidget>
      <TextWidget text={line.label.toUpperCase()} style={{ fontSize: 10, letterSpacing: 0.12, fontWeight: '600', color: colors.muted }} maxLines={1} truncate="END" />
    </FlexWidget>
  );
}

export function RingsWidget({ view, mode }: { view: WidgetView; mode: Mode }) {
  const colors = palette(mode);
  if (view.kind === 'message') {
    return (
      <Shell view={view} colors={colors}>
        <Message view={view} colors={colors} />
      </Shell>
    );
  }
  const [readiness, sleep, load] = view.scores;
  return (
    <Shell view={view} colors={colors}>
      <FlexWidget style={{ flexDirection: 'column', width: 'match_parent', height: 'match_parent', justifyContent: 'space-between' }}>
        <FlexWidget style={{ flexDirection: 'row', width: 'match_parent' }}>
          <RingScore line={sleep} colors={colors} />
          <RingScore line={readiness} colors={colors} />
          <RingScore line={load} colors={colors} />
        </FlexWidget>
        <Footer text={view.age} stale={view.stale} colors={colors} />
      </FlexWidget>
    </Shell>
  );
}

export function DayWidget({ view, mode }: { view: WidgetView; mode: Mode }) {
  const colors = palette(mode);
  if (view.kind === 'message') {
    return (
      <Shell view={view} colors={colors}>
        <Message view={view} colors={colors} />
      </Shell>
    );
  }
  const readiness = view.scores[0];
  const hrv = view.vitals[1];
  return (
    <Shell view={view} colors={colors}>
      <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', height: 'match_parent', alignItems: 'center', flexGap: 14 }}>
        <FlexWidget style={{ width: 84, height: 84, borderRadius: 22, backgroundColor: colors.tile, alignItems: 'center', justifyContent: 'center' }}>
          <TextWidget text={readiness.value.replace('%', '')} style={{ fontSize: 40, fontFamily: NUMBER_FONT, color: colors.tone(readiness.tone) }} maxLines={1} />
        </FlexWidget>
        <FlexWidget style={{ flexDirection: 'column', flex: 1, flexGap: 4 }}>
          <TextWidget text={view.headline} style={{ fontSize: 16, fontWeight: '600', color: colors.text }} maxLines={1} truncate="END" />
          <TextWidget text={view.loadLine} style={{ fontSize: 13, color: colors.muted }} maxLines={1} truncate="END" />
          <TextWidget text={`${hrv.label} ${hrv.note ?? hrv.value}`} style={{ fontSize: 13, color: colors.muted }} maxLines={1} truncate="END" />
          <Footer text={view.age} stale={view.stale} colors={colors} />
        </FlexWidget>
      </FlexWidget>
    </Shell>
  );
}

type SingleKey = 'battery' | 'stress' | 'steps';

function Glyph({ icon, color, size, stroke = 2 }: { icon: WidgetIcon; color: HexColor; size: number; stroke?: number }) {
  return <SvgWidget svg={iconSvg(icon, color, size, stroke)} style={{ width: size, height: size }} />;
}

function Foot({ foot, colors }: { foot: WidgetFoot; colors: Palette }) {
  return (
    <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', flexGap: 3 }}>
      {foot.clock ? <Glyph icon="clock" color={colors.muted} size={10} /> : null}
      {foot.before === '' ? null : <TextWidget text={foot.before} style={{ fontSize: 10, color: colors.muted }} maxLines={1} truncate="END" />}
      {foot.strong === '' ? null : <TextWidget text={foot.strong} style={{ fontSize: 10, fontWeight: '700', color: colors.soft }} maxLines={1} />}
      {foot.after === '' ? null : <TextWidget text={foot.after} style={{ fontSize: 10, color: colors.muted }} maxLines={1} truncate="END" />}
    </FlexWidget>
  );
}

export function SingleWidget({ view, mode, metric }: { view: WidgetView; mode: Mode; metric: SingleKey }) {
  const colors = palette(mode);
  if (view.kind === 'message') {
    return (
      <Shell view={view} colors={colors}>
        <Message view={view} colors={colors} />
      </Shell>
    );
  }
  const item = view[metric];
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      accessibilityLabel={item.a11y}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: 8,
        borderRadius: 20,
        backgroundColor: colors.background,
      }}>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', flexGap: 4 }}>
        <Glyph icon={metric} color={colors.muted} size={11} />
        <TextWidget text={item.label} style={{ fontSize: 11, fontWeight: '600', color: colors.muted }} maxLines={1} truncate="END" />
      </FlexWidget>
      {item.hidden ? (
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', flexGap: 4 }}>
          <Glyph icon="eyeOff" color={colors.muted} size={20} stroke={1.8} />
          <TextWidget text={item.value} style={{ fontSize: 14, fontWeight: '700', color: colors.muted }} maxLines={1} truncate="END" />
        </FlexWidget>
      ) : (
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', flexGap: 4 }}>
          <TextWidget text={item.value} style={{ fontSize: metric === 'steps' ? 22 : 24, fontFamily: NUMBER_FONT, color: colors.tone(item.tone) }} maxLines={1} />
          {item.charging ? <Glyph icon="bolt" color={colors.tone(item.tone === 'muted' ? 'muted' : 'positive')} size={14} stroke={2.2} /> : null}
          {item.level === null ? null : <TextWidget text={item.level.text} style={{ fontSize: 11, fontWeight: '700', color: colors.tone(item.level.tone) }} maxLines={1} truncate="END" />}
        </FlexWidget>
      )}
      <Foot foot={item.foot} colors={colors} />
    </FlexWidget>
  );
}

const SINGLE: Readonly<Partial<Record<WidgetName, SingleKey>>> = { OpenHoopBattery: 'battery', OpenHoopStress: 'stress', OpenHoopSteps: 'steps' };

export function renderWidget(name: WidgetName, view: WidgetView): WidgetRepresentation {
  const single = SINGLE[name];
  if (single !== undefined) return { light: <SingleWidget view={view} mode="light" metric={single} />, dark: <SingleWidget view={view} mode="dark" metric={single} /> };
  if (name === 'OpenHoopOverview') return { light: <OverviewWidget view={view} mode="light" />, dark: <OverviewWidget view={view} mode="dark" /> };
  if (name === 'OpenHoopReadiness') return { light: <ReadinessWidget view={view} mode="light" />, dark: <ReadinessWidget view={view} mode="dark" /> };
  if (name === 'OpenHoopRings') return { light: <RingsWidget view={view} mode="light" />, dark: <RingsWidget view={view} mode="dark" /> };
  if (name === 'OpenHoopDay') return { light: <DayWidget view={view} mode="light" />, dark: <DayWidget view={view} mode="dark" /> };
  return { light: <ScoresWidget view={view} mode="light" />, dark: <ScoresWidget view={view} mode="dark" /> };
}
