import { memo, type ReactElement } from 'react';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { radius, useTheme, type ColorTokens, type Tint } from '@/ui/theme';

import { EXAMPLE_BED, EXAMPLE_STAGES } from './example';
import { LAST_PAGE, STAGE_BAR, type HoopHero, type WelcomeFit } from './fit';
import { HOOP_PIECES, hoopGradientReach, hoopPath } from './hoop';
import { areaPath, dottedAhead, heartRateLine, linePath, type Point } from './line';

const LINE_WIDTH = 2.5;
const AREA_OPACITY = 0.34;
const AREA_ABOVE = 8;
const AREA_BELOW = 12;
const GRADIENT_ANGLE = (120 * Math.PI) / 180;
const FIRST_PIECE = [0];
const OTHER_PIECES = Array.from({ length: HOOP_PIECES - 1 }, (_, i) => i + 1);
const ALL_PIECES = [...FIRST_PIECE, ...OTHER_PIECES];
const WAKING_MIX = 0.4;

const TINTS: readonly Tint[] = ['neutral', 'sleep', 'recoveryHigh', 'load', 'neutral'];

interface LineStop {
  at: number;
  color: string;
  opacity?: number;
}

function mixColors(from: string, to: string, t: number): string {
  const channel = (color: string, i: number): number => parseInt(color.slice(1 + i * 2, 3 + i * 2), 16);
  const mixed = [0, 1, 2].map((i) => Math.round(channel(from, i) + (channel(to, i) - channel(from, i)) * t));
  return `#${mixed.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

export function lineStops(colors: ColorTokens, page: number): readonly LineStop[] {
  const { sleep, readinessHigh, loadBright } = colors.metric;
  const waking = mixColors(sleep, readinessHigh, WAKING_MIX);
  const stops: readonly (readonly LineStop[])[] = [
    [
      { at: 0, color: colors.text, opacity: 0.35 },
      { at: 0.2, color: colors.text },
      { at: 0.8, color: colors.text },
      { at: 1, color: sleep },
    ],
    [
      { at: 0, color: sleep },
      { at: 0.95, color: sleep },
      { at: 1, color: waking },
    ],
    [
      { at: 0, color: waking },
      { at: 0.1, color: readinessHigh },
      { at: 0.75, color: readinessHigh },
      { at: 1, color: loadBright },
    ],
    [
      { at: 0, color: loadBright },
      { at: 1, color: loadBright },
    ],
    [
      { at: 0, color: loadBright },
      { at: 0.5, color: loadBright },
      { at: 1, color: colors.text },
    ],
  ];
  return stops[page] ?? [];
}

function areaColor(colors: ColorTokens, page: number): string | null {
  if (page === 1) return colors.metric.sleep;
  if (page === 2) return colors.metric.readinessHigh;
  return page === 3 ? colors.metric.loadBright : null;
}

function diagonal(width: number, height: number): { x1: number; y1: number; x2: number; y2: number } {
  const dx = Math.sin(GRADIENT_ANGLE);
  const dy = -Math.cos(GRADIENT_ANGLE);
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  return { x1: width / 2 - dx * half, y1: height / 2 - dy * half, x2: width / 2 + dx * half, y2: height / 2 + dy * half };
}

interface HoopProps {
  hero: HoopHero;
  pieces: readonly number[];
  faint?: readonly number[];
}

function HoopShape({ hero, pieces, faint }: HoopProps): ReactElement {
  const { colors } = useTheme();
  const reach = hoopGradientReach(hero.size);
  return (
    <>
      <Defs>
        <LinearGradient id="welcome-hoop" gradientUnits="userSpaceOnUse" x1={-reach} y1={-reach} x2={reach} y2={reach}>
          <Stop offset={0} stopColor={colors.purple} />
          <Stop offset={1} stopColor={colors.accent} />
        </LinearGradient>
      </Defs>
      <G transform={`translate(${hero.cx} ${hero.cy})`}>
        {faint ? <Path d={hoopPath(hero.size, faint)} fill={colors.ringTrack} /> : null}
        <Path d={hoopPath(hero.size, pieces)} fill="url(#welcome-hoop)" />
      </G>
    </>
  );
}

function StageBar({ fit }: { fit: WelcomeFit }): ReactElement {
  const { colors } = useTheme();
  const total = EXAMPLE_STAGES.reduce((sum, [, share]) => sum + share, 0);
  const left = EXAMPLE_BED.from * fit.width;
  const span = (EXAMPLE_BED.to - EXAMPLE_BED.from) * fit.width;
  const top = fit.score.stagesTop;
  const r = STAGE_BAR / 2;
  const edges = EXAMPLE_STAGES.map((_, i) => left + (EXAMPLE_STAGES.slice(0, i).reduce((sum, [, share]) => sum + share, 0) / total) * span);
  const ends = [edges[0] ?? left, left + span - STAGE_BAR];
  return (
    <>
      {[EXAMPLE_STAGES[0], EXAMPLE_STAGES.at(-1)].map((entry, i) =>
        entry ? <Rect key={i} x={ends[i]} y={top} width={STAGE_BAR} height={STAGE_BAR} rx={r} fill={colors.stage[entry[0]]} /> : null,
      )}
      {EXAMPLE_STAGES.map(([stage], i) => {
        const next = edges[i + 1];
        const from = (edges[i] ?? left) + (i === 0 ? r : 0);
        const to = next === undefined ? left + span - r : next + 0.3;
        return <Rect key={i} x={from} y={top} width={to - from} height={STAGE_BAR} fill={colors.stage[stage]} />;
      })}
    </>
  );
}

function Now({ at, hero, width }: { at: Point; hero: HoopHero; width: number }): ReactElement {
  const { colors } = useTheme();
  return (
    <>
      <Path d={dottedAhead(hero, width, at)} fill="none" stroke={colors.text} strokeOpacity={0.6} strokeWidth={LINE_WIDTH} strokeLinecap="round" strokeDasharray={[0.1, 9]} />
      <Circle cx={at.x} cy={at.y} r={14} fill={colors.text} fillOpacity={0.16} />
      <Circle cx={at.x} cy={at.y} r={6} fill={colors.text} />
    </>
  );
}

interface Props {
  page: number;
  fit: WelcomeFit;
}

export const WelcomeBackdrop = memo(function WelcomeBackdrop({ page, fit }: Props): ReactElement {
  const { colors } = useTheme();
  const { width } = fit;
  const height = (fit.sheetTops[page] ?? 0) + radius.lg;
  const lines = heartRateLine(fit);
  const area = areaColor(colors, page);
  const floor = fit.score.lineBottom + AREA_BELOW;
  const tint = TINTS[page] ?? 'neutral';
  const end = lines[page]?.at(-1);
  return (
    <Svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <LinearGradient id="welcome-bg" gradientUnits="userSpaceOnUse" {...diagonal(width, height)}>
          <Stop offset={0} stopColor={colors.tint[tint]} />
          <Stop offset={1} stopColor={colors.background} />
        </LinearGradient>
        <LinearGradient id="welcome-stroke" gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={page === LAST_PAGE ? fit.end.cx : width} y2={0}>
          {lineStops(colors, page).map(({ at, color, opacity }) => (
            <Stop key={at} offset={at} stopColor={color} stopOpacity={opacity ?? 1} />
          ))}
        </LinearGradient>
        {area === null ? null : (
          <LinearGradient id="welcome-area" gradientUnits="userSpaceOnUse" x1={0} y1={fit.score.lineTop - AREA_ABOVE} x2={0} y2={floor}>
            <Stop offset={0} stopColor={area} stopOpacity={AREA_OPACITY} />
            <Stop offset={1} stopColor={area} stopOpacity={0} />
          </LinearGradient>
        )}
      </Defs>
      <Rect x={0} y={0} width={width} height={height} fill="url(#welcome-bg)" />
      {page === 0 ? <HoopShape hero={fit.start} pieces={ALL_PIECES} /> : null}
      {page === LAST_PAGE ? <HoopShape hero={fit.end} pieces={FIRST_PIECE} faint={OTHER_PIECES} /> : null}
      {area === null ? null : <Path d={areaPath(lines, page, width, floor)} fill="url(#welcome-area)" />}
      <Path d={linePath(lines, page, width)} fill="none" stroke="url(#welcome-stroke)" strokeWidth={LINE_WIDTH} strokeLinejoin="round" testID={`welcome-line-${page + 1}`} />
      {page === 1 ? <StageBar fit={fit} /> : null}
      {page === LAST_PAGE && end !== undefined ? <Now at={end} hero={fit.end} width={width} /> : null}
    </Svg>
  );
});
