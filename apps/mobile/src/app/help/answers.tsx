import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { helpGroupFromParam, helpPage, type HelpContext, type HelpEntryView } from '@/data/help';
import { useT } from '@/i18n/useT';
import { Card } from '@/ui/Card';
import { HelpAnswer } from '@/ui/help/HelpAnswer';
import type { IconName } from '@/ui/Icon';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { tile } from '@/ui/manage/tiles';
import { spacing, useTheme } from '@/ui/theme';

const MORE_ICON: Readonly<Record<string, IconName>> = { band: 'band', selfTest: 'shield', coach: 'sparkle' };

function Answers({ entries, opened, testID }: { entries: readonly HelpEntryView[]; opened: string | null; testID: string }): ReactElement {
  const [open, setOpen] = useState<string | null>(opened !== null && entries.some((entry) => entry.id === opened) ? opened : (entries[0]?.id ?? null));
  return (
    <Card style={{ gap: 0, paddingVertical: 2 }} testID={testID}>
      {entries.map((entry, i) => (
        <HelpAnswer key={entry.id} entry={entry} open={open === entry.id} onToggle={() => setOpen(open === entry.id ? null : entry.id)} divider={i < entries.length - 1} />
      ))}
    </Card>
  );
}

export default function AnswersScreen(): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const { alarm } = useAppData();
  const params = useLocalSearchParams<{ group?: string; open?: string }>();
  const group = helpGroupFromParam(params.group);
  const opened = typeof params.open === 'string' ? params.open : null;
  const smartWakeAvailable = alarm.smartAvailable;
  const context: HelpContext = useMemo(() => ({ smartWakeAvailable }), [smartWakeAvailable]);
  const page = helpPage(context, t);
  const shown = group === null ? null : (page.groups.find((view) => view.group === group) ?? null);

  if (shown !== null) {
    return (
      <SettingsPage title={shown.title} testID="help-answers">
        <Answers key={`${shown.group}-${opened ?? ''}`} entries={shown.entries} opened={opened} testID={`help-found-${shown.group}`} />
      </SettingsPage>
    );
  }

  return (
    <SettingsPage title={t('youHelp.answers')} testID="help-answers">
      <View style={{ gap: spacing.sm }}>
        <CapHeader title={t('help.often')} />
        <Answers key={opened ?? ''} entries={page.often} opened={opened} testID="help-often" />
      </View>
      <View style={{ gap: spacing.sm }}>
        <CapHeader title={t('youHelp.byTopic')} />
        <View testID="help-groups">
          <ListGroup>
            {page.groups.map((view) => (
              <ListRow
                key={view.group}
                title={view.title}
                subtitle={t('youHelp.questions', { count: view.entries.length })}
                href={{ pathname: '/help/answers', params: { group: view.group } }}
                testID={`help-group-${view.group}`}
              />
            ))}
          </ListGroup>
        </View>
      </View>
      <View style={{ gap: spacing.sm }} testID="help-problems">
        <CapHeader title={t('youHelp.moreHelp')} />
        <ListGroup>
          {page.more.map((row) => (
            <ListRow key={row.id} icon={tile(colors, MORE_ICON[row.id] ?? 'info', 'plain')} title={row.title} subtitle={row.sub} href={row.href} testID={`help-row-${row.id}`} />
          ))}
        </ListGroup>
      </View>
    </SettingsPage>
  );
}
