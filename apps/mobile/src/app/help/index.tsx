import { router } from 'expo-router';
import { useMemo, useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { helpPage, searchHelp, type HelpContext, type HelpEntryView, type HelpRow } from '@/data/help';
import { buildSearchIndex, entryHref, search } from '@/data/searchIndex';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Page, SectionTitle } from '@/ui/daily/bits';
import { useGuide } from '@/ui/guide/GuideProvider';
import { TOURS, type TourId } from '@/ui/guide/tours';
import { HelpAnswer } from '@/ui/help/HelpAnswer';
import type { IconName } from '@/ui/Icon';
import { ListRow } from '@/ui/ListGroup';
import { SearchField } from '@/ui/SearchField';
import { spacing, useTheme } from '@/ui/theme';

const MAX_QUERY = 60;
const APP_RESULTS = 5;

const ROW_ICON: Readonly<Record<string, IconName>> = {
  report: 'flag',
  band: 'band',
  selfTest: 'shield',
  terms: 'search',
  accuracy: 'target',
  coach: 'sparkle',
  about: 'info',
  support: 'gift',
};

const TOUR_ICON: Readonly<Record<TourId, IconName>> = { today: 'home', night: 'moon', training: 'bolt', band: 'band' };

function Answers({ entries, testID }: { entries: readonly HelpEntryView[]; testID: string }): ReactElement {
  const [open, setOpen] = useState<string | null>(entries[0]?.id ?? null);
  return (
    <Card style={{ gap: 0, paddingVertical: 2 }} testID={testID}>
      {entries.map((entry, i) => (
        <HelpAnswer key={entry.id} entry={entry} open={open === entry.id} onToggle={() => setOpen(open === entry.id ? null : entry.id)} divider={i < entries.length - 1} />
      ))}
    </Card>
  );
}

function Rows({ rows, testID }: { rows: readonly HelpRow[]; testID: string }): ReactElement {
  const { colors } = useTheme();
  return (
    <Card style={{ gap: 0, paddingVertical: 2 }} testID={testID}>
      {rows.map((row) => (
        <ListRow
          key={row.id}
          testID={`help-row-${row.id}`}
          icon={{ icon: ROW_ICON[row.id] ?? 'info', color: colors.textSoft, background: colors.surfaceAlt }}
          title={row.title}
          subtitle={row.sub}
          href={row.href ?? undefined}
          onPress={row.href === null ? () => router.push('/help/report') : undefined}
        />
      ))}
    </Card>
  );
}

export default function HelpScreen(): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { alarm } = useAppData();
  const guide = useGuide();
  const [query, setQuery] = useState('');
  const smartWakeAvailable = alarm.smartAvailable;
  const context: HelpContext = useMemo(() => ({ smartWakeAvailable }), [smartWakeAvailable]);
  const page = helpPage(context, t);
  const trimmed = query.trim();
  const found = useMemo(() => (trimmed === '' ? null : searchHelp(trimmed, context, t)), [trimmed, context, t]);
  const index = useMemo(() => buildSearchIndex({ t, language }), [t, language]);
  const inApp = useMemo(() => (trimmed === '' ? [] : search(index, trimmed).slice(0, APP_RESULTS)), [index, trimmed]);
  const startTour = (tour: TourId): void => {
    if (guide === null) router.push(TOURS[tour].open);
    else guide.startTour(tour);
  };

  return (
    <Page
      title={t('help.title')}
      testID="help"
      hero={
        <View style={{ gap: spacing.sm }}>
          <SearchField value={query} onChangeText={(text) => setQuery(text.slice(0, MAX_QUERY))} label={t('help.search')} testID="help-search" />
          <AppText variant="label" muted>
            {page.searchHint}
          </AppText>
        </View>
      }>
      {found !== null ? (
        <>
          {found.length === 0 && inApp.length === 0 ? (
            <AppText variant="body" muted testID="help-no-match">
              {t('help.noMatch')}
            </AppText>
          ) : null}
          {found.map((group) => (
            <View key={group.group} style={{ gap: spacing.md }}>
              <SectionTitle title={group.title} />
              <Answers entries={group.entries} testID={`help-found-${group.group}`} />
            </View>
          ))}
          {inApp.length === 0 ? null : (
            <View style={{ gap: spacing.md }}>
              <SectionTitle title={t('help.inApp')} />
              <Card style={{ gap: 0, paddingVertical: 2 }} testID="help-in-app">
                {inApp.map((entry) => (
                  <ListRow key={entry.id} testID={`help-app-${entry.id}`} title={entry.label} subtitle={entry.sub} href={entryHref(entry, null)} />
                ))}
              </Card>
            </View>
          )}
        </>
      ) : (
        <>
          <View style={{ gap: spacing.md }}>
            <SectionTitle title={t('help.often')} />
            <Answers entries={page.often} testID="help-often" />
          </View>
          <View style={{ gap: spacing.md }}>
            <SectionTitle title={t('help.tours')} />
            <AppText variant="label" muted>
              {t('help.toursSub')}
            </AppText>
            <Card style={{ gap: 0, paddingVertical: 2 }} testID="help-tours">
              {page.tours.map((tour) => (
                <ListRow
                  key={tour.id}
                  testID={`help-tour-${tour.id}`}
                  icon={{ icon: TOUR_ICON[tour.id], color: colors.textSoft, background: colors.surfaceAlt }}
                  title={tour.title}
                  subtitle={tour.stops}
                  onPress={() => startTour(tour.id)}
                />
              ))}
            </Card>
          </View>
          <View style={{ gap: spacing.md }}>
            <SectionTitle title={t('help.problems')} />
            <Rows rows={page.problems} testID="help-problems" />
          </View>
          <View style={{ gap: spacing.md }}>
            <SectionTitle title={t('help.lookUp')} />
            <Rows rows={page.lookUp} testID="help-look-up" />
          </View>
        </>
      )}
    </Page>
  );
}
