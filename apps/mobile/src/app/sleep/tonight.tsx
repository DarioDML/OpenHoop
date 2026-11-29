import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { singleParam } from '@/data/dailyDerived';
import { useT } from '@/i18n/useT';
import { Segmented } from '@/ui/controls';
import { Page } from '@/ui/daily/bits';
import { AlarmSection, plannerMinutes } from '@/ui/sleep/tonight/AlarmSection';
import { JetLagSection } from '@/ui/sleep/tonight/JetLagSection';
import { PlannerSection } from '@/ui/sleep/tonight/PlannerSection';

type TonightSection = 'planner' | 'alarm' | 'trip';

const SECTIONS: readonly TonightSection[] = ['planner', 'alarm', 'trip'];

function isSection(value: string | null): value is TonightSection {
  return value !== null && (SECTIONS as readonly string[]).includes(value);
}

interface Shown {
  section: TonightSection;
  minutes: number | null;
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
  const [shown, setShown] = useState<Shown>(() => shownFrom(sectionParam, minutesParam));

  useEffect(() => {
    if (sectionParam === null && minutesParam === null) return;
    setShown(shownFrom(sectionParam, minutesParam));
  }, [sectionParam, minutesParam]);

  const open = (section: TonightSection, minutes: number | null): void => {
    setShown({ section, minutes });
    router.setParams({ section, minutes: minutes === null ? undefined : String(minutes) });
  };

  const options = SECTIONS.map((section) => ({ value: section, label: t(`tonight.section.${section}`), testID: `tonight-section-${section}` }));

  return (
    <Page title={t('tonight.title')} tint="sleep" testID="sleep-tonight" hero={<Segmented options={options} value={shown.section} onChange={(section) => open(section, null)} testID="tonight-sections" />}>
      {shown.section === 'planner' ? <PlannerSection onAlarm={(minutes) => open('alarm', minutes)} /> : null}
      {shown.section === 'alarm' ? <AlarmSection key={shown.minutes ?? 'plan'} fromPlanner={shown.minutes} /> : null}
      {shown.section === 'trip' ? <JetLagSection /> : null}
    </Page>
  );
}
