import { router } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { TOUR_IDS } from '@/ui/guide/tours';
import { Icon } from '@/ui/Icon';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { useUpdateStatus } from '@/ui/settings/AboutPanel';
import { appVersionText } from '@/ui/settings/sections/AboutSettings';
import { radius, spacing, useTheme } from '@/ui/theme';

function SearchEntry(): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="search"
      accessibilityLabel={t('help.search')}
      onPress={() => router.push('/find')}
      testID="help-search"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        minHeight: 52,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: colors.borderStrong,
        backgroundColor: colors.surfaceAlt,
        opacity: pressed ? 0.8 : 1,
      })}>
      <Icon name="search" color={colors.textMuted} size={20} />
      <AppText variant="lead" color={colors.textFaint} style={{ flex: 1 }}>
        {t('help.search')}
      </AppText>
    </Pressable>
  );
}

function Section({ title, testID, children }: { title: string; testID: string; children: ReactNode }): ReactElement {
  return (
    <View style={{ gap: spacing.sm }} testID={testID}>
      <CapHeader title={title} />
      <ListGroup>{children}</ListGroup>
    </View>
  );
}

export default function HelpScreen(): ReactElement {
  const { t } = useT();
  const update = useUpdateStatus('youHelp.versionOff');
  return (
    <SettingsPage title={t('set.section.help')} testID="help">
      <SearchEntry />
      <ListGroup>
        <ListRow title={t('youHelp.answers')} subtitle={t('youHelp.answersSub')} href="/help/answers" testID="help-row-answers" />
        <ListRow title={t('help.tours')} subtitle={t('youHelp.toursSub', { count: TOUR_IDS.length })} href="/help/tours" testID="help-row-tours" />
        <ListRow title={t('youHelp.words')} subtitle={t('youHelp.wordsSub')} href="/settings/terms" testID="setting-row-glossary" />
        <ListRow title={t('help.row.report')} subtitle={t('help.row.reportSub')} onPress={() => router.push('/help/report')} testID="help-row-report" />
      </ListGroup>
      <Section title={t('help.row.made')} testID="settings-section-accuracy">
        <ListRow title={t('set.accuracyReport')} subtitle={t('youHelp.accuracySub')} href="/you/accuracy" testID="setting-row-accuracyReport" />
        <ListRow title={t('youHelp.calc')} subtitle={t('youHelp.calcSub')} href="/you/accuracy" testID="setting-row-calculation" />
        <ListRow title={t('youHelp.levels')} subtitle={t('youHelp.levelsSub')} href="/help/levels" testID="help-row-levels" />
      </Section>
      <Section title={t('youHelp.about')} testID="settings-section-about">
        <ListRow title={t('set.about')} subtitle={t('youHelp.aboutSub')} href="/help/about" testID="setting-row-about" />
        <ListRow title={t('set.support')} subtitle={t('set.support.sub')} href="/help/support" testID="setting-row-support" />
        <ListRow title={t('set.version')} subtitle={update.text} value={appVersionText()} href="/update" testID="setting-row-version" />
      </Section>
    </SettingsPage>
  );
}
