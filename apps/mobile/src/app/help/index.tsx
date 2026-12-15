import { router } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { View } from 'react-native';

import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { TOUR_IDS } from '@/ui/guide/tours';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { SearchButton } from '@/ui/SearchButton';
import { useUpdateStatus } from '@/ui/settings/AboutPanel';
import { appVersionText } from '@/ui/settings/sections/AboutSettings';
import { spacing } from '@/ui/theme';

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
      <SearchButton label={t('help.search')} testID="help-search" />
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
