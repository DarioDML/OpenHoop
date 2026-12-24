import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { isOneOf } from '@openhoop/protocol/guards';

import { singleParam } from '@/data/dailyDerived';
import { useT } from '@/i18n/useT';
import { Segmented } from '@/ui/controls';
import { Page } from '@/ui/daily/bits';
import { AlarmSection, plannerMinutes } from '@/ui/sleep/tonight/AlarmSection';
import { JetLagSection } from '@/ui/sleep/tonight/JetLagSection';
import { PlannerSection } from '@/ui/sleep/tonight/PlannerSection';
import { spacing } from '@/ui/theme';

type TonightSection = 'planner' | 'alarm' | 'trip';

const SECTIONS: readonly TonightSection[] = ['planner', 'alarm', 'trip'];

function isSection(value: string | null): value is TonightSection {
  return isOneOf(SECTIONS, value);
}

interface Shown {
  section: TonightSection;
  minutes: number | null;
}

interface AlarmDraft {
  minutes: number | null;
  key: number;
}

function shownFrom(section: string | null, minutes: string | null): Shown {
  const fromPlanner = plannerMinutes(minutes);
  if (isSection(section)) return { section, minutes: section === 'alarm' ? fromPlanner : null };
  return fromPlanner === null ? { section: 'planner', minutes: null } : { section: 'alarm', minutes: fromPlanner };
}

export default function TonightScreen() {
  const { t } = useT();
  const params = useLocalSearchParams<{ section?: string | string[]; minutes?: string | string[] }>();
  const sectionParam = singleParam(params.section);
  const minutesParam = singleParam(params.minutes);
  const [initial] = useState<Shown>(() => shownFrom(sectionParam, minutesParam));
  const [section, setSection] = useState<TonightSection>(initial.section);
  const [alarm, setAlarm] = useState<AlarmDraft>({ minutes: initial.minutes, key: 0 });
  const [visited, setVisited] = useState<readonly TonightSection[]>([initial.section]);
  if (!visited.includes(section)) setVisited([...visited, section]);

  useEffect(() => {
    if (sectionParam === null && minutesParam === null) return;
    const next = shownFrom(sectionParam, minutesParam);
    setSection(next.section);
    if (next.minutes !== null) setAlarm((current) => (current.minutes === next.minutes ? current : { minutes: next.minutes, key: current.key + 1 }));
  }, [sectionParam, minutesParam]);

  const open = (next: TonightSection, minutes: number | null): void => {
    setSection(next);
    if (minutes !== null) setAlarm((current) => ({ minutes, key: current.key + 1 }));
    router.setParams({ section: next, minutes: minutes === null ? undefined : String(minutes) });
  };

  const panel = (id: TonightSection, body: ReactElement): ReactElement | null =>
    visited.includes(id) || section === id ? (
      <View testID={`tonight-panel-${id}`} style={section === id ? { gap: spacing.md } : { display: 'none' }}>
        {body}
      </View>
    ) : null;

  const options = SECTIONS.map((id) => ({ value: id, label: t(`tonight.section.${id}`), testID: `tonight-section-${id}` }));

  return (
    <Page title={t('tonight.title')} tint="sleep" testID="sleep-tonight" hero={<Segmented options={options} value={section} onChange={(id) => open(id, null)} testID="tonight-sections" />}>
      {panel('planner', <PlannerSection onAlarm={(minutes) => open('alarm', minutes)} />)}
      {panel('alarm', <AlarmSection key={alarm.key} fromPlanner={alarm.minutes} />)}
      {panel('trip', <JetLagSection />)}
    </Page>
  );
}
