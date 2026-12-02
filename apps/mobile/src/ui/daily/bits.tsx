import type { DayRecord } from '@openhoop/core';
import type { Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { Baseline } from '@/data/derived';
import { rangeStatus } from '@/data/derived';
import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { openTab } from '@/lib/openTab';
import { AppHeader } from '@/ui/AppHeader';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import type { ChipTone } from '@/ui/Chip';
import { useExplain, useMissing, type ExplainTarget } from '@/ui/explain/ExplainProvider';
import { Icon } from '@/ui/Icon';
import type { IconTileStyle } from '@/ui/ListGroup';
import { missingStatus } from '@/ui/explain/whyText';
import { Num } from '@/ui/Num';
import { StateCard } from '@/ui/StateCard';
import { TopBar } from '@/ui/TopBar';
import { Screen } from '@/ui/Screen';
import { radius, spacing, useTheme, type Tint } from '@/ui/theme';

export function useRangeChip(): (value: number | null, baseline: Baseline | null, decimals: number) => { label: string; tone: ChipTone } | null {
  const { t, language } = useT();
  return (value, baseline, decimals) => {
    if (value === null) return null;
    const status = rangeStatus(value, baseline);
    if (status === null || baseline === null) return { label: t('range.calibrating'), tone: 'neutral' };
    const low = formatNumber(baseline.low, decimals, language);
    const high = formatNumber(baseline.high, decimals, language);
    return { label: t(`range.${status}`, { low, high }), tone: status === 'within' ? 'positive' : 'warning' };
  };
}

interface StatRowProps {
  label: string;
  value: string;
  caption?: string;
  below?: ReactNode;
  right?: ReactNode;
  href?: Href;
  explain?: ExplainTarget;
  testID?: string;
}

/** Why a value is missing, in the place of the number; the row around it opens the reason. */
export function WhyValue({ target, testID, inline = false }: { target: ExplainTarget; testID?: string; inline?: boolean }) {
  const { t, language } = useT();
  const missing = useMissing(target);
  const status = missing === null ? t('why.notYet') : missingStatus(t, language, missing, 'compact');
  return (
    <View
      testID={testID ? `${testID}-why` : undefined}
      style={inline ? { minHeight: 44, justifyContent: 'flex-start', flexShrink: 1 } : { minHeight: 44, justifyContent: 'center', flexShrink: 1, maxWidth: '60%' }}>
      <AppText variant="bodyStrong" muted style={{ textAlign: inline ? 'left' : 'right' }}>
        {status}
      </AppText>
    </View>
  );
}

const NUMBER_LIKE = /^[\d\s.,:%+−–-]*\d[\d\s.,:%+−–-]*(\s?[a-zA-Z/°%]{1,6})?$/;

export function StatRow({ label, value, caption, below, right, href, explain, testID }: StatRowProps) {
  const { colors } = useTheme();
  const { detail } = useExplain();
  const target: ExplainTarget | undefined = explain === undefined ? undefined : { ...explain, ...(href === undefined ? {} : { href }) };
  const press = target ? () => detail(target) : href ? () => openTab(href) : null;
  const numeric = NUMBER_LIKE.test(value);
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingVertical: spacing.xs }}>
      <View testID={testID ? `${testID}-name-column` : undefined} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 96, gap: 2 }}>
        <AppText variant="body" style={{ fontWeight: '500' }} testID={testID ? `${testID}-name` : undefined}>
          {label}
        </AppText>
        {caption ? (
          <AppText variant="label" muted>
            {caption}
          </AppText>
        ) : null}
        {below ? (
          <View testID={testID ? `${testID}-below` : undefined} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2, marginBottom: spacing.sm }}>
            {below}
          </View>
        ) : null}
      </View>
      {right}
      {explain?.shown?.value === null ? (
        <WhyValue target={explain} testID={testID} />
      ) : numeric ? (
        <Num size={22} testID={testID ? `${testID}-value` : undefined} style={{ flexShrink: 1, maxWidth: '60%', textAlign: 'right' }}>
          {value}
        </Num>
      ) : (
        <AppText variant="bodyStrong" numeric testID={testID ? `${testID}-value` : undefined} style={{ flexShrink: 1, maxWidth: '60%', textAlign: 'right' }}>
          {value}
        </AppText>
      )}
      {press ? <Icon name="chevronRight" size={16} color={colors.textMuted} /> : null}
    </View>
  );
  if (press === null) return <View testID={testID}>{body}</View>;
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={[label, value, caption].filter((part): part is string => part !== undefined && part !== '').join(', ')} onPress={press} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      {body}
    </Pressable>
  );
}

export function Divider() {
  const { colors } = useTheme();
  return <View style={{ height: 1, backgroundColor: colors.border }} />;
}

interface PageProps {
  title: string;
  tint?: Tint;
  children: ReactNode;
  hero?: ReactNode;
  right?: ReactNode;
  testID?: string;
  footer?: ReactNode;
  close?: boolean;
  scrollEnabled?: boolean;
  tabRoot?: boolean;
}

/** Tinted header with a top bar (and optional hero) over a sheet of cards. */
export function Page({ title, tint = 'neutral', children, hero, right, testID, footer, close = false, scrollEnabled, tabRoot = false }: PageProps) {
  return (
    <Screen
      testID={testID}
      tint={tint}
      footer={footer}
      scrollEnabled={scrollEnabled}
      withTabBar={tabRoot}
      header={
        <>
          {tabRoot ? <AppHeader title={title} right={right} search /> : <TopBar title={title} right={right} close={close} />}
          {hero}
        </>
      }>
      {children}
    </Screen>
  );
}

export function NoDataPage({ title, body, tabRoot = false, testID }: { title: string; body: string; tabRoot?: boolean; testID?: string }) {
  const { t } = useT();
  return (
    <Page title={title} tabRoot={tabRoot} testID={testID}>
      <StateCard icon="calendar" tone="neutral" title={t('daily.noDataTitle')} body={body} actionLabel={t('daily.backToToday')} onAction={() => openTab('/')} />
    </Page>
  );
}

export function useLatestDay(): { days: DayRecord[]; day: DayRecord | null; index: number } {
  const { days } = useAppData();
  const index = days.length - 1;
  return { days, day: days[index] ?? null, index };
}

interface CalloutProps {
  title: string;
  body: string;
  tone?: 'default' | 'warning';
}

export function Callout({ title, body, tone = 'default' }: CalloutProps) {
  return (
    <Card tone={tone} style={{ gap: 6 }}>
      <AppText variant="bodyStrong">{title}</AppText>
      <AppText variant="body" muted>
        {body}
      </AppText>
    </Card>
  );
}

interface CapRowProps {
  title: string;
  links?: ReadonlyArray<{ label: string; onPress: () => void; testID?: string }>;
}

export function CapRow({ title, links = [] }: CapRowProps) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm }}>
      <AppText variant="section" accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>
        {title}
      </AppText>
      <View style={{ flexDirection: 'row', flexShrink: 0, gap: spacing.md }}>
        {links.map((link) => (
          <Pressable key={link.label} testID={link.testID} accessibilityRole="link" onPress={link.onPress} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
            <AppText variant="link">
              {link.label}
            </AppText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

interface DotsProps {
  dots: ReadonlyArray<boolean | null>;
  color: string;
}

export const WEEK_DOT_MIN = 9;
export const WEEK_DOT_GAP = 4;

export function weekDotsMinWidth(count: number): number {
  return count * WEEK_DOT_MIN + Math.max(0, count - 1) * WEEK_DOT_GAP;
}

export function WeekDots({ dots, color }: DotsProps) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: WEEK_DOT_GAP }}>
      {dots.map((on, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            minWidth: WEEK_DOT_MIN,
            maxWidth: 14,
            aspectRatio: 1,
            borderRadius: radius.pill,
            backgroundColor: on === true ? color : 'transparent',
            borderWidth: on === true ? 0 : 1.5,
            borderColor: on === null ? colors.border : colors.textFaint,
          }}
        />
      ))}
    </View>
  );
}

interface IconTileProps {
  tile: IconTileStyle;
  size?: number;
  children?: ReactNode;
  testID?: string;
}

export function IconTile({ tile, size = 36, children, testID }: IconTileProps) {
  return (
    <View
      testID={testID}
      style={{
        width: size,
        height: size,
        borderRadius: size > 40 ? radius.md - 4 : radius.sm,
        backgroundColor: tile.background,
        alignItems: 'center',
        justifyContent: 'center',
        flex: 0,
      }}>
      {children ?? <Icon name={tile.icon} color={tile.color} size={Math.round(size * 0.5)} strokeWidth={size > 40 ? 1.75 : 2} />}
    </View>
  );
}

export function GoalSeal({ size = 20, label, testID }: { size?: number; label: string; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLabel={label} testID={testID}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path
          d="M12 1.5l2.6 2.3 3.4-.4.8 3.4 3 1.7-1.3 3.2 1.3 3.2-3 1.7-.8 3.4-3.4-.4L12 22.5l-2.6-2.3-3.4.4-.8-3.4-3-1.7 1.3-3.2-1.3-3.2 3-1.7.8-3.4 3.4.4z"
          fill={colors.positive}
        />
        <Path d="M8 12.2l2.7 2.7L16.2 9.4" fill="none" stroke={colors.background} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

interface ProgressBarProps {
  fraction: number;
  color: string;
  height?: number;
  testID?: string;
}

export function ProgressBar({ fraction, color, height = 8, testID }: ProgressBarProps) {
  const { colors } = useTheme();
  const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  return (
    <View testID={testID} style={{ height, borderRadius: radius.pill, backgroundColor: colors.surface3, overflow: 'hidden' }}>
      <View style={{ width: `${clamped * 100}%`, height, borderRadius: radius.pill, backgroundColor: color }} />
    </View>
  );
}

interface SectionTitleProps {
  title: string;
  links?: ReadonlyArray<{ label: string; onPress: () => void; testID?: string }>;
}

export function SectionTitle({ title, links = [] }: SectionTitleProps) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', marginTop: spacing.sm, columnGap: spacing.md }}>
      <AppText variant="section" accessibilityRole="header" style={{ flexShrink: 1 }}>
        {title}
      </AppText>
      {links.length > 0 ? (
        <View style={{ flexDirection: 'row', gap: spacing.lg }}>
          {links.map((link) => (
            <Pressable key={link.label} testID={link.testID} accessibilityRole="link" onPress={link.onPress} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
              <AppText variant="link">
                {link.label}
              </AppText>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
