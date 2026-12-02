import type { ReactElement } from 'react';
import { Animated, Pressable, View } from 'react-native';

import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Icon } from '@/ui/Icon';
import { useLayout } from '@/ui/layout';
import { radius, spacing, useTheme } from '@/ui/theme';

import { LAST_PAGE, TOP_BAR, WELCOME_PAGES } from './fit';

const DOT = 8;
const PILL = 22;
const DOT_GAP = 6;
const PITCH = DOT + DOT_GAP;
const PILL_EXTRA = PILL - DOT;
const FAINT = 0.2;

interface DotsProps {
  page: number;
  width: number;
  scrollX: Animated.Value;
}

function WelcomeDots({ page, width, scrollX }: DotsProps): ReactElement {
  const { colors } = useTheme();
  const { t } = useT();
  const pill = scrollX.interpolate({ inputRange: [0, LAST_PAGE * width], outputRange: [0, LAST_PAGE * PITCH], extrapolate: 'clamp' });
  return (
    <View
      accessible
      accessibilityLabel={t('onboarding.welcome.step', { page: page + 1, total: WELCOME_PAGES })}
      testID="welcome-dots"
      style={{ width: WELCOME_PAGES * PITCH - DOT_GAP + PILL_EXTRA, height: DOT }}>
      {Array.from({ length: LAST_PAGE }, (_, i) => {
        const ahead = (i + 1) * PITCH + PILL_EXTRA;
        const behind = i * PITCH;
        const translateX = scrollX.interpolate({ inputRange: [i * width, (i + 1) * width], outputRange: [ahead, behind], extrapolate: 'clamp' });
        return <Animated.View key={i} style={{ position: 'absolute', width: DOT, height: DOT, borderRadius: radius.pill, backgroundColor: colors.text, opacity: FAINT, transform: [{ translateX }] }} />;
      })}
      <Animated.View style={{ position: 'absolute', width: PILL, height: DOT, borderRadius: radius.pill, backgroundColor: colors.text, transform: [{ translateX: pill }] }} />
    </View>
  );
}

interface Props extends DotsProps {
  top: number;
  onBack: () => void;
  onSkip: () => void;
}

export function WelcomeTopBar({ page, width, scrollX, top, onBack, onSkip }: Props): ReactElement {
  const { colors } = useTheme();
  const { t } = useT();
  const { gutter } = useLayout();
  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', zIndex: 1, left: 0, right: 0, top, height: TOP_BAR, paddingHorizontal: gutter, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <View pointerEvents="box-none" style={{ flex: 1, minWidth: 0, alignItems: 'flex-start' }}>
        {page > 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('common.back')} hitSlop={8} onPress={onBack} testID="welcome-back" style={{ width: 44, height: 44, justifyContent: 'center' }}>
            <Icon name="back" color={colors.text} strokeWidth={2} />
          </Pressable>
        ) : null}
      </View>
      <WelcomeDots page={page} width={width} scrollX={scrollX} />
      <View pointerEvents="box-none" style={{ flex: 1, minWidth: 0, alignItems: 'flex-end' }}>
        {page < LAST_PAGE ? (
          <Pressable accessibilityRole="button" hitSlop={8} onPress={onSkip} testID="welcome-skip" style={{ minWidth: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' }}>
            <AppText variant="link" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2}>
              {t('onboarding.welcome.skip')}
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
