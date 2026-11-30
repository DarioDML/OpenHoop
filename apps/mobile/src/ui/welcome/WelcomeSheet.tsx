import type { ReactElement, ReactNode, Ref } from 'react';
import { ScrollView, View, type HostInstance } from 'react-native';

import { AppText } from '@/ui/AppText';
import { useLayout } from '@/ui/layout';
import { radius, spacing, useTheme } from '@/ui/theme';

import { SHEET_GAP, SHEET_TOP_PAD, type SheetNeed } from './fit';

interface Props {
  page: number;
  top: number;
  bottomPad: number;
  scrolls: boolean;
  title: string;
  body: string;
  notice?: ReactNode;
  children: ReactNode;
  headerRef: Ref<HostInstance>;
  onMeasure: (page: number, part: keyof SheetNeed, height: number) => void;
}

export function WelcomeSheet({ page, top, bottomPad, scrolls, title, body, notice, children, headerRef, onMeasure }: Props): ReactElement {
  const { colors } = useTheme();
  const { gutter } = useLayout();
  const id = `welcome-sheet-${page + 1}`;
  return (
    <View
      testID={id}
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top,
        bottom: 0,
        paddingTop: SHEET_TOP_PAD,
        paddingBottom: bottomPad,
        borderTopLeftRadius: radius.lg,
        borderTopRightRadius: radius.lg,
        backgroundColor: colors.sheet,
      }}>
      <ScrollView style={{ flex: 1 }} scrollEnabled={scrolls} showsVerticalScrollIndicator={scrolls} bounces={false} overScrollMode="never" testID={`${id}-scroll`}>
        <View style={{ paddingHorizontal: gutter, gap: spacing.sm }} onLayout={(event) => onMeasure(page, 'text', event.nativeEvent.layout.height)} testID={`${id}-text`}>
          <View ref={headerRef} accessible accessibilityRole="header" accessibilityLabel={title}>
            <AppText variant="h1" textBreakStrategy="balanced">
              {title}
            </AppText>
          </View>
          <AppText variant="lead" soft>
            {body}
          </AppText>
          {notice}
        </View>
      </ScrollView>
      <View style={{ paddingHorizontal: gutter, marginTop: SHEET_GAP }}>
        <View style={{ gap: spacing.md }} onLayout={(event) => onMeasure(page, 'actions', event.nativeEvent.layout.height)} testID={`${id}-actions`}>
          {children}
        </View>
      </View>
    </View>
  );
}
