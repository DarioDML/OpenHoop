import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { STAND_OUT_KEYS, type StandOutKey } from '@/data/standOut';
import type { StandOutRowView, StandOutTrack, StandOutView } from '@/data/standOutView';
import { AppText } from '@/ui/AppText';
import { Icon, type IconName } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { radius, spacing, useTheme } from '@/ui/theme';

export const STAND_OUT_ICON: Readonly<Record<StandOutKey, IconName>> = {
  restingHr: 'heart',
  hrv: 'pulse',
  respiratoryRate: 'lungs',
  skinTemp: 'thermometer',
  spo2: 'drop',
  asleepH: 'moon',
  steps: 'steps',
  load: 'bolt',
};

const USUAL_FROM = 0.375;
const USUAL_TO = 0.625;

function pct(value: number): `${number}%` {
  return `${Math.round(value * 1000) / 10}%`;
}

interface StripProps {
  view: StandOutView;
  size: 'large' | 'small';
  /** The surface the strip sits on, so the dots get a matching ring. */
  ring: string;
  testID?: string;
}

/** One column per value: the shaded band is the usual, the dot is this day, higher is up. A dash marks a value not compared. */
export function StandOutStrip({ view, size, ring, testID }: StripProps): ReactElement {
  const { colors } = useTheme();
  const large = size === 'large';
  const height = large ? 132 : 56;
  const band = view.rows.find((row) => row.track !== null)?.track ?? null;
  const from = band?.usualFrom ?? USUAL_FROM;
  const to = band?.usualTo ?? USUAL_TO;
  const label = [view.headline, view.sub].filter((part): part is string => part !== null).join('. ');
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} testID={testID} style={{ paddingHorizontal: 4 }}>
      <View style={{ position: 'absolute', left: 0, right: 0, top: height * (1 - to), height: height * (to - from), borderRadius: radius.sm, backgroundColor: colors.surface3 }} />
      <View style={{ flexDirection: 'row' }}>
        {STAND_OUT_KEYS.map((key) => {
          const row = view.rows.find((r) => r.key === key);
          const dot = row?.track?.dot ?? null;
          const stood = row?.standsOut === true;
          const dotSize = stood ? (large ? 18 : 14) : large ? 12 : 10;
          return (
            <View key={key} style={{ flex: 1, alignItems: 'center', gap: spacing.sm }} testID={testID === undefined ? undefined : `${testID}-${key}`}>
              <View style={{ width: '100%', height }}>
                {dot === null ? (
                  <View style={{ position: 'absolute', left: '50%', top: height / 2 - 1, width: 8, height: 2, marginLeft: -4, borderRadius: 2, backgroundColor: colors.textMuted }} />
                ) : (
                  <View
                    testID={testID === undefined ? undefined : `${testID}-${key}-${stood ? 'stood' : 'like'}`}
                    style={{
                      position: 'absolute',
                      left: '50%',
                      top: height * (1 - dot) - dotSize / 2,
                      width: dotSize,
                      height: dotSize,
                      marginLeft: -dotSize / 2,
                      borderRadius: radius.pill,
                      backgroundColor: stood ? colors.text : colors.textSoft,
                      borderWidth: 2,
                      borderColor: ring,
                    }}
                  />
                )}
              </View>
              <Icon name={STAND_OUT_ICON[key]} size={large ? 20 : 16} color={stood ? colors.text : colors.textMuted} />
            </View>
          );
        })}
      </View>
    </View>
  );
}

function TrackBar({ track, tall, label }: { track: StandOutTrack; tall: boolean; label: string }): ReactElement {
  const { colors } = useTheme();
  const height = tall ? 14 : 8;
  const dot = tall ? 16 : 12;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ height: Math.max(height, dot), justifyContent: 'center', marginHorizontal: dot / 2 }}>
      <View style={{ height, borderRadius: radius.pill, backgroundColor: colors.surface3 }}>
        <View style={{ position: 'absolute', left: pct(track.usualFrom), width: pct(track.usualTo - track.usualFrom), top: 0, bottom: 0, borderRadius: radius.pill, backgroundColor: colors.textFaint }} />
      </View>
      {tall
        ? track.earlier.map((place, i) => (
            <View key={i} style={{ position: 'absolute', left: pct(place), width: 5, height: 5, marginLeft: -2.5, borderRadius: radius.pill, backgroundColor: colors.text, opacity: 0.85 }} />
          ))
        : null}
      <View style={{ position: 'absolute', left: pct(track.dot), width: dot, height: dot, marginLeft: -dot / 2, borderRadius: radius.pill, backgroundColor: colors.text, borderWidth: 2, borderColor: colors.surface }} />
    </View>
  );
}

function splitDelta(delta: string): { number: string; unit: string | null } {
  const cut = delta.indexOf(' ');
  return cut === -1 ? { number: delta, unit: null } : { number: delta.slice(0, cut), unit: delta.slice(cut + 1) };
}

/** A value that stood out: how far from the average, its place among the usual days, and the value with the usual range in words. */
export function StoodOutRow({ row, divider, testID }: { row: StandOutRowView; divider: boolean; testID: string }): ReactElement {
  const { colors } = useTheme();
  const delta = row.delta === null ? null : splitDelta(row.delta);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={row.label}
      onPress={() => router.push(row.href)}
      testID={testID}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingVertical: 14, borderBottomWidth: divider ? 1 : 0, borderBottomColor: colors.border, opacity: pressed ? 0.8 : 1 })}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={STAND_OUT_ICON[row.key]} size={20} color={colors.text} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.sm }}>
          <AppText variant="name" testID={`${testID}-name`}>
            {row.name}
          </AppText>
          {delta === null ? null : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Num size={24} unit={delta.unit ?? undefined} unitSize={14} unitColor={colors.textMuted} testID={`${testID}-delta`}>
                {delta.number}
              </Num>
              <Icon name="chevronRight" size={16} color={colors.textMuted} />
            </View>
          )}
        </View>
        {row.track === null ? null : <TrackBar track={row.track} tall label={row.detail ?? row.label} />}
        {row.detail === null ? null : (
          <AppText variant="label" soft testID={`${testID}-detail`}>
            {row.detail}
          </AppText>
        )}
        {row.rank === null ? null : (
          <AppText variant="label" muted testID={`${testID}-rank`}>
            {row.rank}
          </AppText>
        )}
      </View>
    </Pressable>
  );
}

/** A value that was like the wearer's own days: its name, a small bar with the usual and the dot, and the value. */
export function LikeRow({ row, divider, testID }: { row: StandOutRowView; divider: boolean; testID: string }): ReactElement {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={row.label}
      onPress={() => router.push(row.href)}
      testID={testID}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingVertical: 10, borderBottomWidth: divider ? 1 : 0, borderBottomColor: colors.border, opacity: pressed ? 0.8 : 1 })}>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <AppText variant="name" testID={`${testID}-name`}>
          {row.name}
        </AppText>
        {row.track === null ? null : <TrackBar track={row.track} tall={false} label={row.label} />}
      </View>
      <AppText variant="bodyStrong" numeric testID={`${testID}-value`}>
        {row.value}
      </AppText>
    </Pressable>
  );
}
