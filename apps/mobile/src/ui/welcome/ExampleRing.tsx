import type { ReactElement } from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { AppText } from '@/ui/AppText';
import { Num } from '@/ui/Num';
import { Ring } from '@/ui/Ring';
import { useTheme } from '@/ui/theme';

import { OWN_WEIGHT } from './fit';

const DESIGN = 200;
const STROKE = 10;
const VALUE = 96;
const UNIT = 43;
const GAP = 6;
const GAP_FROM = 0.75;
const LABEL = { size: 12, line: 16, min: 11, maxScale: 1.2, spacing: 0.14, oneLineFrom: 0.9 } as const;
const TARGET = { radius: 106, stroke: 3, opacity: 0.55 } as const;

export interface RingLabel {
  lines: readonly string[];
  size: number;
}

const LETTER_WIDTHS: ReadonlyArray<readonly [RegExp, number]> = [
  [/[ I·]/, 0.3],
  [/[0-9]/, 0.64],
];
const CAPITAL_WIDTH = 0.68;

function capWidth(text: string): number {
  return [...text.toUpperCase()].reduce((sum, letter) => sum + (LETTER_WIDTHS.find(([pattern]) => pattern.test(letter))?.[1] ?? CAPITAL_WIDTH) + LABEL.spacing, 0);
}

function chord(radius: number, offset: number): number {
  return 2 * Math.sqrt(Math.max(0, radius * radius - offset * offset));
}

function labelGap(k: number): number {
  return k < GAP_FROM ? 0 : GAP * k;
}

export function ringLabel(parts: readonly string[], joiner: string, ring: number, textScale: number): RingLabel {
  const k = ring / DESIGN;
  const wanted = Math.max(LABEL.min, LABEL.size * k * Math.min(textScale, LABEL.maxScale));
  const inner = ring / 2 - STROKE * k;
  const line = wanted * (LABEL.line / LABEL.size);
  const sizeOf = (lines: readonly string[]): number =>
    lines.reduce((smallest, text, i) => {
      const below = (VALUE * k + labelGap(k) + lines.length * line) / 2 - (lines.length - 1 - i) * line;
      return Math.min(smallest, chord(inner, below) / capWidth(text));
    }, wanted);
  const whole = [parts.join(joiner)];
  const lines = parts.length < 2 || sizeOf(whole) >= wanted * LABEL.oneLineFrom ? whole : parts;
  return { lines, size: sizeOf(lines) };
}

interface Props {
  size: number;
  fraction: number;
  color: string;
  value: string;
  unit?: string;
  valueColor?: string;
  label: RingLabel;
  labelColor: string;
  target?: { from: number; to: number };
  testID?: string;
}

export function ExampleRing({ size, fraction, color, value, unit, valueColor, label, labelColor, target, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const k = size / DESIGN;
  const outer = 2 * (TARGET.radius + TARGET.stroke) * k;
  const around = 2 * Math.PI * TARGET.radius * k;
  return (
    <View testID={testID} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {target ? (
        <Svg width={outer} height={outer} style={{ position: 'absolute', left: (size - outer) / 2, top: (size - outer) / 2 }}>
          <Circle
            cx={outer / 2}
            cy={outer / 2}
            r={TARGET.radius * k}
            stroke={colors.metric.loadBright}
            strokeOpacity={TARGET.opacity}
            strokeWidth={TARGET.stroke}
            strokeLinecap="round"
            strokeDasharray={`${around * (target.to - target.from)} ${around}`}
            rotation={-90 + target.from * 360}
            origin={`${outer / 2}, ${outer / 2}`}
            fill="none"
          />
        </Svg>
      ) : null}
      <Ring size={size + 2} strokeWidth={STROKE * k} fraction={fraction} color={color}>
        <View style={{ alignItems: 'center', gap: labelGap(k) }}>
          <Num size={Math.round(VALUE * k)} unit={unit} unitSize={Math.round(UNIT * k)} color={valueColor} maxFontSizeMultiplier={1} style={[OWN_WEIGHT, { lineHeight: Math.round(VALUE * k) }]}>
            {value}
          </Num>
          <View style={{ alignItems: 'center' }}>
            {label.lines.map((line) => (
              <AppText
                key={line}
                variant="cap"
                color={labelColor}
                allowFontScaling={false}
                style={{ fontSize: label.size, lineHeight: Math.round((label.size * LABEL.line) / LABEL.size), letterSpacing: label.size * LABEL.spacing }}>
                {line}
              </AppText>
            ))}
          </View>
        </View>
      </Ring>
    </View>
  );
}
