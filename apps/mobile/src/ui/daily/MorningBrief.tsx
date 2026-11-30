import type { ReactNode } from 'react';

import { useAppData } from '@/data/context';
import { visibleReadiness } from '@/data/derived';
import { readinessNightsLeft } from '@/data/progress';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { CoachAsk } from '@/ui/CoachAsk';
import { BriefShell, PlanCard, StatChips, type BriefStat } from '@/ui/daily/BriefPage';
import { morningPlan, morningQuestion } from '@/ui/daily/briefText';
import { NoDataPage } from '@/ui/daily/bits';
import { LevelNote } from '@/ui/LevelNote';
import { PARITY } from '@/ui/parity';
import { readinessBand, useTheme } from '@/ui/theme';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { termName } from '@/data/terms';

export function MorningBrief({ switcher }: { switcher?: ReactNode }) {
  const { days, userData, cycle } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const index = days.length - 1;
  const day = days[index];
  if (!day) return <NoDataPage title={t('home.brief')} body={t('empty.body')} testID="brief-none" />;

  const visible = visibleReadiness(day);
  const shownReadiness = visible.value;
  const band = readinessBand(shownReadiness);
  const nightsLeft = readinessNightsLeft(days, index);
  const stats: BriefStat[] = [
    {
      id: 'readiness',
      label: termName('readiness', t),
      value: shownReadiness === null ? null : formatNumber(shownReadiness, 0, language),
      missing: nightsLeft === null ? undefined : t(countKey(nightsLeft, 'why.status.nightsOne', 'why.status.nights'), { count: nightsLeft }),
      unit: '%',
      tone: band === 'high' ? 'positive' : band === null ? 'neutral' : 'warning',
      explain: { term: 'readiness', index, shown: { value: null, unit: null, reason: visible.reason } },
    },
    {
      id: 'sleep',
      label: t('home.week.sleep'),
      value: day.sleep.score.value === null ? null : formatNumber(day.sleep.score.value, 0, language),
      unit: '%',
      tone: 'purple',
      explain: { term: 'sleepScore', index, shown: { value: null, unit: null, reason: day.sleep.score.reason } },
    },
    {
      id: 'hrv',
      label: termName('hrv', t),
      value: day.hrv.value === null ? null : formatNumber(day.hrv.value, 0, language),
      unit: ` ${t('unit.ms')}`,
      explain: { term: 'hrv', index, shown: { value: null, unit: null, reason: day.hrv.reason } },
    },
  ];
  const heading = userData.name ? t('home.goodMorningName', { name: userData.name }) : t('home.goodMorning');
  const plan = morningPlan(t, language, days, index, userData.journal, userData.journalQuestions, loadTargetsHidden(userData.pregnancyPrefs, cycle));

  return (
    <BriefShell switcher={switcher} testID="morning-brief" title={t('home.brief')} tint="community" icon="sun" iconColor={colors.gold} heading={heading} sub={<StatChips stats={stats} />}>
      <AppText variant="capLarge" muted>
        {t('brief.todaysPlan')}
      </AppText>
      {plan.length > 0 ? (
        <PlanCard items={plan} testID="brief-plan" />
      ) : (
        <Card>
          <AppText variant="body" muted>
            {t('home.briefEmpty')}
          </AppText>
        </Card>
      )}
      <CoachAsk question={morningQuestion(t, days, index)} testID="brief-ask" />
      <LevelNote level={PARITY.readiness} text={t('home.briefNote')} />
    </BriefShell>
  );
}
