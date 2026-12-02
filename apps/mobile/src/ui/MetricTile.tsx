import type { Href } from 'expo-router';
import type { ReactElement } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import type { TermId } from '@/data/terms';
import type { ParityLevel } from '@/data/types';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';

import { AppText, WordFitText } from './AppText';
import { Card } from './Card';
import { Chip, type ChipTone } from './Chip';
import type { UsualView } from './daily/useUsual';
import { useExplain, useMissing, type ExplainTarget } from './explain/ExplainProvider';
import { missingStatus } from './explain/whyText';
import { levelWord, spokenParts } from './levelWord';
import { Num } from './Num';
import { maxFontScale, radius, typeScale, useTheme } from './theme';
import { UsualBlock, usualViewText } from './UsualBlock';

const LABEL_LINES = 2;

interface Props {
  label: string;
  value: number | null;
  level: ParityLevel;
  unit?: string;
  reason?: string | null;
  decimals?: number;
  format?: (value: number) => string;
  caption?: string;
  usual?: UsualView | null;
  goal?: { fraction: number; color: string } | null;
  chip?: { label: string; tone: ChipTone } | null;
  href?: Href;
  explain?: { term: TermId; index: number; label?: string; windowDays?: number };
  size?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

interface MissingValueProps {
  target: ExplainTarget;
  testID?: string;
}

export function MissingValue({ target, testID }: MissingValueProps): ReactElement {
  const { t, language } = useT();
  const explain = useExplain();
  const missing = useMissing(target);
  const status = missing === null ? t('why.noNumber') : missingStatus(t, language, missing, 'row');
  return (
    <Pressable accessibilityRole="button" testID={testID ? `${testID}-why` : undefined} onPress={() => explain.why(target)} style={{ minHeight: 44, justifyContent: 'center' }}>
      <AppText variant="bodyStrong" muted testID={testID ? `${testID}-reason` : undefined}>
        {`${status} ›`}
      </AppText>
    </Pressable>
  );
}

export function labelBlockHeight(fontScale: number, lines = LABEL_LINES): number {
  const scale = Number.isFinite(fontScale) && fontScale > 0 ? Math.min(fontScale, maxFontScale.name) : 1;
  return Math.ceil(typeScale.name.lineHeight * scale) * lines;
}

function GoalBar({ fraction, color, testID }: { fraction: number; color: string; testID?: string }): ReactElement {
  const { colors } = useTheme();
  const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  return (
    <View testID={testID} style={{ height: 6, borderRadius: radius.pill, backgroundColor: colors.ringTrack, overflow: 'hidden', marginVertical: 6 }}>
      <View style={{ width: `${clamped * 100}%`, height: 6, borderRadius: radius.pill, backgroundColor: color }} />
    </View>
  );
}

function MissingTile({ target, testID }: MissingValueProps): ReactElement {
  const { t, language } = useT();
  const missing = useMissing(target);
  const status = missing === null ? t('why.noNumber') : missingStatus(t, language, missing, 'row');
  return (
    <View style={{ gap: 4 }} testID={testID ? `${testID}-why` : undefined}>
      <AppText variant="cardTitle" soft testID={testID ? `${testID}-reason` : undefined}>
        {status}
      </AppText>
      <AppText variant="label" muted>
        {t('tile.tapWhy')}
      </AppText>
    </View>
  );
}

/** One value: its name, the number with its unit or scale, where it lies, and one line. The whole tile opens how it was made. */
export function MetricTile({ label, value, level, unit, reason = null, decimals = 0, format, caption, usual = null, goal = null, chip, href, explain, size = 32, style, testID }: Props) {
  const { t, language, reason: reasonLabel } = useT();
  const { colors } = useTheme();
  const explainer = useExplain();
  const shownValue = value === null ? null : format ? format(value) : formatNumber(value, decimals, language);
  const target: ExplainTarget | null = explain ? { ...explain, shown: { value: shownValue, unit: unit ?? null, reason }, level, ...(href === undefined ? {} : { href }) } : null;
  const spoken = spokenParts([
    shownValue === null ? label : `${label} ${shownValue}${unit ? ` ${unit}` : ''}`,
    shownValue === null ? reasonLabel(reason) : null,
    usual === null || shownValue === null ? null : usualViewText(t, usual),
    chip?.label,
    caption,
    levelWord(t, level),
  ]);
  return (
    <Card href={target ? undefined : href} onPress={target ? () => explainer.detail(target) : undefined} style={[{ gap: 8 }, style]} testID={testID} accessibilityLabel={spoken}>
      <View style={{ minHeight: labelBlockHeight(1, 1) }} testID={testID ? `${testID}-label` : undefined}>
        <WordFitText variant="name" numberOfLines={LABEL_LINES} testID={testID ? `${testID}-name` : undefined}>
          {label}
        </WordFitText>
      </View>
      <View style={{ flexGrow: 1, justifyContent: 'flex-end', gap: 8 }}>
        {shownValue !== null ? (
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
            <Num size={size} testID={testID ? `${testID}-value` : undefined} adjustsFontSizeToFit style={{ flexShrink: 1 }}>
              {shownValue}
            </Num>
            {unit ? (
              <Num size={16} weight="medium" color={colors.textMuted} style={{ flexShrink: 0 }} testID={testID ? `${testID}-unit` : undefined}>
                {unit}
              </Num>
            ) : null}
          </View>
        ) : target ? (
          <MissingTile target={target} testID={testID} />
        ) : (
          <AppText variant="cardTitle" soft testID={testID ? `${testID}-reason` : undefined}>
            {reasonLabel(reason)}
          </AppText>
        )}
        {usual !== null && shownValue !== null ? <UsualBlock view={usual} unit={unit ?? ''} testID={testID ? `${testID}-usual` : undefined} /> : null}
        {goal !== null && shownValue !== null ? <GoalBar fraction={goal.fraction} color={goal.color} testID={testID ? `${testID}-goal` : undefined} /> : null}
        {chip && shownValue !== null ? <Chip label={chip.label} tone={chip.tone} testID={testID ? `${testID}-chip` : undefined} /> : null}
        {caption ? (
          <AppText variant="label" muted testID={testID ? `${testID}-caption` : undefined}>
            {caption}
          </AppText>
        ) : null}
      </View>
    </Card>
  );
}
