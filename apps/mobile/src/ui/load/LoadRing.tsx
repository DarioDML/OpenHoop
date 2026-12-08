import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import type { AimRange } from '@/data/readinessDerived';
import { useT } from '@/i18n/useT';
import { displayLoadRange, formatLoad, LOAD_DISPLAY_MAX, toDisplayLoad } from '@/lib/loadDisplay';
import { termName } from '@/data/termNames';
import { AppText } from '@/ui/AppText';
import { HiddenMark } from '@/ui/HiddenMark';
import { Num } from '@/ui/Num';
import { hiddenDash } from '@/ui/Ring';
import { useTheme } from '@/ui/theme';

interface Props {
  value: number | null;
  aim: AimRange | null;
  caption: string;
  reason?: string | null;
  size?: number;
  numberSize?: number;
  tick?: number | null;
  hidden?: boolean;
  onExplain?: () => void;
  testID?: string;
}

const OUTER_STROKE = 3;
const RING_STROKE = 10;
const RING_INSET = 15;
const CAPTION_WIDTH_RATIO = 0.55;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function LoadRing({ value: rawValue, aim: rawAim, caption, reason = null, size = 220, numberSize = 88, tick: rawTick = null, hidden = false, onExplain, testID }: Props): ReactElement {
  const value = hidden ? null : rawValue;
  const aim = hidden ? null : rawAim;
  const tick = hidden ? null : rawTick;
  const { colors } = useTheme();
  const { t, language, reason: reasonLabel } = useT();
  const half = size / 2;
  const outerR = half - OUTER_STROKE - 1;
  const ringR = half - RING_INSET;
  const outerC = 2 * Math.PI * outerR;
  const ringC = 2 * Math.PI * ringR;
  const max = LOAD_DISPLAY_MAX;
  const target = aim === null ? null : displayLoadRange(aim.low, aim.high);
  const fraction = value === null ? 0 : clamp01(toDisplayLoad(value) / max);
  const aimStart = target === null ? 0 : clamp01(target.low / max);
  const aimSpan = target === null ? 0 : clamp01(target.high / max) - aimStart;
  const shown = value === null ? null : formatLoad(value, language);
  const tickAngle = tick === null ? null : clamp01(tick / max) * 2 * Math.PI - Math.PI / 2;
  const tickInner = ringR - RING_STROKE / 2 - 2;
  const tickOuter = ringR + RING_STROKE / 2 + 2;
  const a11y = hidden
    ? t('stealth.hiddenA11y', { label: termName('load', t) })
    : shown === null
      ? reasonLabel(reason)
      : target === null
        ? t('loadScreen.ring.a11y', { value: shown, max })
        : t('loadScreen.ring.a11yTarget', { value: shown, max, low: target.low, high: target.high });

  const ring = (
    <View accessible accessibilityRole="image" accessibilityLabel={a11y} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        {aimSpan > 0 ? (
          <Circle
            testID={testID === undefined ? undefined : `${testID}-target`}
            cx={half}
            cy={half}
            r={outerR}
            stroke={colors.metric.loadBright}
            strokeOpacity={0.6}
            strokeWidth={OUTER_STROKE}
            strokeLinecap="round"
            strokeDasharray={`${outerC * aimSpan} ${outerC}`}
            rotation={-90 + aimStart * 360}
            origin={`${half}, ${half}`}
            fill="none"
          />
        ) : null}
        <Circle cx={half} cy={half} r={ringR} stroke={colors.ringTrack} strokeWidth={RING_STROKE} strokeDasharray={hidden ? hiddenDash(RING_STROKE) : undefined} fill="none" />
        {fraction > 0 ? (
          <Circle
            cx={half}
            cy={half}
            r={ringR}
            stroke={colors.metric.load}
            strokeWidth={RING_STROKE}
            strokeLinecap="round"
            strokeDasharray={`${ringC * fraction} ${ringC}`}
            rotation={-90}
            origin={`${half}, ${half}`}
            fill="none"
          />
        ) : null}
        {tickAngle === null ? null : (
          <Line
            testID={testID === undefined ? undefined : `${testID}-tick`}
            x1={half + tickInner * Math.cos(tickAngle)}
            y1={half + tickInner * Math.sin(tickAngle)}
            x2={half + tickOuter * Math.cos(tickAngle)}
            y2={half + tickOuter * Math.sin(tickAngle)}
            stroke={colors.text}
            strokeWidth={2}
            strokeLinecap="round"
          />
        )}
      </Svg>
      {hidden ? (
        <HiddenMark size="large" testID={testID === undefined ? undefined : `${testID}-hidden`} />
      ) : shown === null ? (
        <AppText variant="label" muted style={{ textAlign: 'center', paddingHorizontal: 36 }}>
          {reasonLabel(reason)}
        </AppText>
      ) : (
        <View style={{ alignItems: 'center', gap: 4 }}>
          <Num size={numberSize} maxFontSizeMultiplier={1}>
            {shown}
          </Num>
          <AppText
            variant="body"
            soft
            testID={testID === undefined ? undefined : `${testID}-caption`}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            maxFontSizeMultiplier={1.2}
            style={{ maxWidth: Math.round(size * CAPTION_WIDTH_RATIO), textAlign: 'center', fontWeight: '500' }}>
            {caption}
          </AppText>
        </View>
      )}
    </View>
  );

  return (
    <View testID={testID} style={{ alignItems: 'center' }}>
      {onExplain !== undefined ? (
        <Pressable accessibilityRole="button" accessibilityLabel={a11y} testID={testID === undefined ? undefined : `${testID}-${!hidden && value === null ? 'why' : 'open'}`} onPress={onExplain} style={{ minWidth: 44, minHeight: 44 }}>
          {ring}
        </Pressable>
      ) : (
        ring
      )}
    </View>
  );
}
