import { Pressable, View } from 'react-native';

import type { ParityLevel } from '@/data/types';
import { formatNumber } from '@/lib/format';
import { useT } from '@/i18n/useT';

import { AppText } from './AppText';
import { HiddenMark } from './HiddenMark';
import { Num } from './Num';
import { Ring } from './Ring';
import { useTheme } from './theme';

export interface BuildingRing {
  left: number;
  have: number;
  need: number;
}

interface Props {
  label: string;
  value: number | null;
  max: number;
  level?: ParityLevel;
  reason?: string | null;
  decimals?: number;
  calibrating?: boolean;
  size?: number;
  strokeWidth?: number;
  showLabel?: boolean;
  color?: string;
  numberColor?: string;
  unit?: string;
  sublabel?: string;
  numberSize?: number;
  unitSize?: number;
  tickValue?: number | null;
  scale?: string;
  building?: BuildingRing | null;
  hidden?: boolean;
  onExplain?: () => void;
  testID?: string;
}

export function ScoreRing({
  label,
  value,
  max,
  reason = null,
  decimals = 0,
  calibrating = false,
  size = 104,
  strokeWidth = 7,
  showLabel = true,
  color,
  numberColor: numberColorProp,
  unit,
  sublabel,
  numberSize,
  unitSize,
  tickValue = null,
  scale,
  building = null,
  hidden = false,
  onExplain,
  testID,
}: Props) {
  const { colors } = useTheme();
  const { language, t, reason: reasonLabel } = useT();
  const missing = building !== null || value === null;
  const arcColor = calibrating ? colors.textMuted : (color ?? colors.accent);
  const numberColor = calibrating ? colors.textMuted : (numberColorProp ?? color ?? colors.text);

  const ring = (
    <Ring
      size={size}
      strokeWidth={strokeWidth}
      fraction={hidden || value === null ? null : value / max}
      dashed={hidden}
      color={building === null ? arcColor : colors.pink}
      segments={hidden || building === null ? null : { count: building.need, filled: building.have }}
      tickFraction={hidden || tickValue === null ? null : tickValue / max}>
      {hidden ? (
        <View accessible accessibilityLabel={t('stealth.hiddenA11y', { label })}>
          <HiddenMark size="large" testID={testID ? `${testID}-hidden` : undefined} />
        </View>
      ) : building !== null ? (
        <View
          style={{ alignItems: 'center', gap: 2 }}
          accessible
          accessibilityLabel={building.left === 1 ? t('readiness.nightsLeftA11yOne') : t('readiness.nightsLeftA11y', { count: building.left })}>
          <Num size={Math.round(size * 0.38)} color={colors.pink}>
            {formatNumber(building.left, 0, language)}
          </Num>
          <AppText variant="label" color={colors.pink} numberOfLines={2} style={{ textAlign: 'center', maxWidth: size * 0.6 }}>
            {building.left === 1 ? t('readiness.nightsLeftOne') : t('readiness.nightsLeft')}
          </AppText>
        </View>
      ) : value !== null ? (
        <View style={{ alignItems: 'center', gap: 2 }}>
          <Num size={numberSize ?? Math.round(size * 0.38)} color={numberColor} unit={scale === undefined ? unit : undefined} unitSize={unitSize ?? Math.round(size * 0.17)} maxFontSizeMultiplier={1}>
            {formatNumber(value, decimals, language)}
          </Num>
          {scale !== undefined ? (
            <AppText variant="body" soft maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit testID={testID ? `${testID}-scale` : undefined} style={{ fontWeight: '500', maxWidth: size * 0.62, textAlign: 'center' }}>
              {scale}
            </AppText>
          ) : sublabel ? (
            <AppText variant="label" color={numberColor} maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit style={{ maxWidth: size * 0.62, textAlign: 'center' }}>
              {sublabel}
            </AppText>
          ) : null}
        </View>
      ) : (
        <AppText variant="caption" muted style={{ textAlign: 'center', paddingHorizontal: 14 }}>
          {reasonLabel(reason)}
        </AppText>
      )}
    </Ring>
  );

  return (
    <View style={{ alignItems: 'center', gap: 10 }} testID={testID}>
      {onExplain !== undefined ? (
        <Pressable accessibilityRole="button" accessibilityLabel={hidden ? t('stealth.hiddenA11y', { label }) : missing ? undefined : `${label} ${formatNumber(value, decimals, language)}${scale === undefined ? (unit ?? '') : ` ${scale}`}`} testID={testID ? `${testID}-${missing ? 'why' : 'open'}` : undefined} onPress={onExplain} style={{ minWidth: 44, minHeight: 44 }}>
          {ring}
        </Pressable>
      ) : (
        ring
      )}
      {showLabel ? (
        <View style={{ alignItems: 'center', gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <AppText variant="label" muted numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {label}
            </AppText>
          </View>
        </View>
      ) : null}
    </View>
  );
}

interface TickLineProps {
  value: number | null;
  past: boolean;
  format?: (value: number) => string;
  testID?: string;
}

/** Says in words what the white tick on a ring is: the value of the day before. */
export function RingTickLine({ value, past, format, testID }: TickLineProps) {
  const { colors } = useTheme();
  const { t, language } = useT();
  if (value === null) return null;
  const shown = format === undefined ? formatNumber(value, 0, language) : format(value);
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
      <View style={{ width: 2, height: 12, borderRadius: 2, backgroundColor: colors.text }} />
      <AppText variant="label" soft style={{ flexShrink: 1 }}>
        {t(past ? 'ring.tickDay' : 'ring.tick', { value: shown })}
      </AppText>
    </View>
  );
}
