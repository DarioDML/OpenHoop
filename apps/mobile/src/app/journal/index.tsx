import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { singleParam } from '@/data/dailyDerived';
import { useT } from '@/i18n/useT';
import { Segmented } from '@/ui/controls';
import { HealthPage } from '@/ui/health/HealthPage';
import { JournalHistory } from '@/ui/journal/JournalHistory';
import { JournalImpacts } from '@/ui/journal/JournalImpacts';
import { JournalDayPicker, JournalLog, JournalSaveButton, useJournalLog } from '@/ui/journal/JournalLog';
import { spacing } from '@/ui/theme';
import { IconButton } from '@/ui/TopBar';

type JournalTab = 'log' | 'impacts' | 'history';

const TABS: readonly JournalTab[] = ['log', 'impacts', 'history'];

function tabOf(value: string | null): JournalTab | null {
  return TABS.find((tab) => tab === value) ?? null;
}

export default function JournalScreen() {
  const { t } = useT();
  const params = useLocalSearchParams<{ tab?: string | string[] }>();
  const linked = tabOf(singleParam(params.tab));
  const [tab, setTab] = useState<JournalTab>(linked ?? 'log');
  const [seenLink, setSeenLink] = useState<JournalTab | null>(linked);
  const [infoOpen, setInfoOpen] = useState(false);
  const log = useJournalLog();
  if (linked !== seenLink) {
    setSeenLink(linked);
    if (linked !== null) setTab(linked);
  }

  const right =
    tab === 'log' ? (
      <IconButton icon="edit" label={t('journal.customize.title')} onPress={() => router.push('/journal/customize')} testID="journal-edit" />
    ) : tab === 'impacts' ? (
      <IconButton icon="info" label={t('readinessImpacts.info.title')} onPress={() => setInfoOpen(true)} testID="impacts-info" />
    ) : undefined;

  return (
    <HealthPage
      title={t('journal.pageTitle')}
      tint="coach"
      testID="journal"
      footer={tab === 'log' ? <JournalSaveButton log={log} /> : undefined}
      right={right}
      hero={
        <View style={{ gap: spacing.md }}>
          <Segmented<JournalTab>
            options={TABS.map((key) => ({ value: key, label: t(`journal.tab.${key}`), testID: `journal-tab-${key}` }))}
            value={tab}
            onChange={setTab}
            testID="journal-tabs"
          />
          {tab === 'log' ? <JournalDayPicker log={log} /> : null}
        </View>
      }>
      {tab === 'log' ? <JournalLog log={log} /> : tab === 'impacts' ? <JournalImpacts infoOpen={infoOpen} onCloseInfo={() => setInfoOpen(false)} onOpenLog={() => setTab('log')} /> : <JournalHistory />}
    </HealthPage>
  );
}
