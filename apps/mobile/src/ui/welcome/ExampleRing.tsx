import type { ReactElement } from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { AppText } from '@/ui/AppText';
import { Num } from '@/ui/Num';
import { Ring } from '@/ui/Ring';
import { useTheme } from '@/ui/theme';

const DESIGN = 200;
const STROKE = 10;
const VALUE = 96;
const VALUE_LINE = 1.05;
const UNIT = 43;
const GAP = 6;
const LABEL = { size: 12, line: 16, min: 11, maxScale: 1.2, spacing: 0.14, perLetter: 0.78 } as const;
const TARGET = { radius: 106, stroke: 3, opacity: 0.55 } as const;

export interface RingLabel {
  lines: readonly string[];
  size: number;
}

function chord(radius: number, offset: number): number {
  return 2 * Math.sqrt(Math.max(0, radius * radius - offset * offset));
}

export function ringLabel(parts: readonly string[], joiner: string, ring: number, textScale: number): RingLabel {
  const k = ring / DESIGN;
  const wanted = Math.max(LABEL.min, LABEL.size * k * Math.min(textScale, LABEL.maxScale));
  const inner = ring / 2 - STROKE * k;
  const room = (lines: number): number => chord(inner, (VALUE * VALUE_LINE * k + GAP * k + lines * wanted * (LABEL.line / LABEL.size)) / 2);
  const size = (text: string, lines: number): number => Math.min(wanted, room(lines) / (text.length * LABEL.perLetter));
  const whole = parts.join(joiner);
  if (parts.length < 2 || size(whole, 1) === wanted) return { lines: [whole], size: size(whole, 1) };
  return { lines: parts, size: Math.min(...parts.map((part) => size(part, parts.length))) };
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
        <View style={{ alignItems: 'center', gap: GAP * k }}>
          <Num size={Math.round(VALUE * k)} unit={unit} unitSize={Math.round(UNIT * k)} color={valueColor} maxFontSizeMultiplier={1}>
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
