import type { Href } from 'expo-router';
import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { openTab } from '@/lib/openTab';
import { activityIcon } from '@/ui/activity/ActivityGlyph';
import { AppText } from '@/ui/AppText';
import { Icon, type IconName } from '@/ui/Icon';
import { radius, spacing, useTheme } from '@/ui/theme';
import type { SetAsideEntry } from '@/data/setAside';

import { SetAsideTag } from './SetAsideTag';

export function entryIcon(entry: SetAsideEntry): IconName {
  switch (entry.item.kind) {
    case 'activity':
    case 'workout':
      return activityIcon(entry.activityType);
    case 'sleep':
      return 'moon';
    case 'heart-rate':
      return 'heart';
  }
}

export function SetAsideIcon({ icon }: { icon: IconName }): ReactElement {
  const { colors } = useTheme();
  return (
    <View style={{ width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} color={colors.textSoft} size={20} />
    </View>
  );
}

interface Props {
  title: string;
  subtitle: string;
  tags: readonly string[];
  note?: string;
  icon: IconName;
  href: Href | null;
  testID: string;
}

export function SetAsideRow({ title, subtitle, tags, note, icon, href, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const content = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 68, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surface }}>
      <SetAsideIcon icon={icon} />
      <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
        <AppText variant="body" style={{ fontWeight: '500' }}>
          {title}
        </AppText>
        <AppText variant="label" muted numeric>
          {subtitle}
        </AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingTop: 4 }}>
          {tags.map((tag, i) => (
            <SetAsideTag key={`${tag}-${i}`} label={tag} />
          ))}
          {note === undefined ? null : (
            <AppText variant="label" muted style={{ flexShrink: 1 }}>
              {note}
            </AppText>
          )}
        </View>
      </View>
      {href === null ? null : <Icon name="chevronRight" color={colors.textMuted} size={18} />}
    </View>
  );
  if (href === null) return <View testID={testID}>{content}</View>;
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={() => openTab(href)} style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}>
      {content}
    </Pressable>
  );
}
