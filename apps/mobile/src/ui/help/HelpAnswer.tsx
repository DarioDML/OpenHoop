import { router } from 'expo-router';
import { useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import type { HelpEntryView } from '@/data/help';
import { useT } from '@/i18n/useT';
import { openTab } from '@/lib/openTab';
import { AppText } from '@/ui/AppText';
import { useGuide } from '@/ui/guide/GuideProvider';
import { Icon } from '@/ui/Icon';
import { radius, spacing, useTheme } from '@/ui/theme';

/** One question: tap to read the answer in place, with its links and, where there is one, a guide that shows it on the real screen. */
export function HelpAnswer({ entry, open, onToggle, divider }: { entry: HelpEntryView; open: boolean; onToggle: () => void; divider: boolean }): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const guide = useGuide();
  const [blocked, setBlocked] = useState<string | null>(null);
  const testID = `help-${entry.id}`;
  const showMe = (): void => {
    if (guide === null) return;
    if (entry.tour !== null) {
      guide.startTour(entry.tour);
      return;
    }
    if (entry.guide !== null) setBlocked(guide.startGuide(entry.guide));
  };
  return (
    <View style={{ borderBottomWidth: divider ? 1 : 0, borderBottomColor: colors.border }} testID={testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        testID={`${testID}-question`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm, opacity: pressed ? 0.8 : 1 })}>
        <AppText variant="name" style={{ flex: 1 }}>
          {entry.question}
        </AppText>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={18} color={colors.textMuted} />
      </Pressable>
      {open ? (
        <View style={{ gap: spacing.sm, paddingBottom: spacing.md }} testID={`${testID}-answer`}>
          {entry.paragraphs.map((paragraph) => (
            <AppText key={paragraph} variant="body" soft>
              {paragraph}
            </AppText>
          ))}
          {entry.links.map((link) => (
            <Pressable key={link.label} accessibilityRole="link" onPress={() => openTab(link.href)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
              <AppText variant="link" color={colors.link}>
                {link.label}
              </AppText>
              <Icon name="chevronRight" size={16} color={colors.link} />
            </Pressable>
          ))}
          {entry.report ? (
            <Pressable accessibilityRole="link" onPress={() => router.push('/help/report')} testID={`${testID}-report`} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
              <AppText variant="link" color={colors.link}>
                {t('report.title')}
              </AppText>
              <Icon name="chevronRight" size={16} color={colors.link} />
            </Pressable>
          ) : null}
          {guide !== null && (entry.guide !== null || entry.tour !== null) ? (
            <Pressable
              accessibilityRole="button"
              onPress={showMe}
              testID={`${testID}-show-me`}
              style={({ pressed }) => ({ minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: 18, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, opacity: pressed ? 0.8 : 1 })}>
              <Icon name="playCircle" size={18} color={colors.text} />
              <AppText variant="name">{t('help.showMe')}</AppText>
            </Pressable>
          ) : null}
          {blocked === null ? null : (
            <AppText variant="label" soft testID={`${testID}-blocked`}>
              {blocked}
            </AppText>
          )}
        </View>
      ) : null}
    </View>
  );
}
