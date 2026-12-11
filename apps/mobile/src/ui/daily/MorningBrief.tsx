import type { DayRecord } from '@openhoop/core';
import { useState, type ReactNode } from 'react';

import { useAppData } from '@/data/context';
import { usePlannerWake } from '@/data/usePlannerWake';
import { visibleReadiness } from '@/data/derived';
import { eventStatus } from '@/data/event';
import { feelingFirst, type FeelingFirst } from '@/data/feelingFirst';
import { readinessNightsLeft } from '@/data/progress';
import { hiddenMetrics } from '@/data/stealth';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatNumber, todayIso } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { CoachAsk } from '@/ui/CoachAsk';
import { BriefShell, PlanCard, StatChips, type BriefStat } from '@/ui/daily/BriefPage';
import { morningPlan, morningQuestion } from '@/ui/daily/briefText';
import { NoDataPage } from '@/ui/daily/bits';
import { WhyEasySheet } from '@/ui/daily/WhyEasySheet';
import { LevelNote } from '@/ui/LevelNote';
import { ListRow } from '@/ui/ListGroup';
import { PARITY } from '@/ui/parity';
import { standOutSentence, useStandOutView } from '@/ui/standOut/StandOutCard';
import { readinessBand, useTheme } from '@/ui/theme';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { termName } from '@/data/terms';

/** The brief's row for what stood out last night, opening its page. */
function StoodOutRow({ days, index }: { days: readonly DayRecord[]; index: number }) {
  const { t } = useT();
  const { colors } = useTheme();
  const view = useStandOutView(days, index);
  const day = days[index]?.day;
  return (
    <Card style={{ gap: 0, paddingVertical: 4 }}>
      <ListRow
        testID="brief-stood-out"
        icon={{ icon: 'sparkle', color: colors.textSoft, background: colors.surfaceAlt }}
        title={t('standOut.title')}
        subtitle={standOutSentence(view)}
        href={day === undefined ? '/stood-out' : { pathname: '/stood-out', params: { day } }}
      />
    </Card>
  );
}

export function MorningBrief({ switcher }: { switcher?: ReactNode }) {
  const { days, userData, cycle } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const [why, setWhy] = useState<FeelingFirst | null>(null);
  const index = days.length - 1;
  const wake = usePlannerWake(days, index);
  const day = days[index];
  if (!day) return <NoDataPage title={t('home.brief')} body={t('empty.body')} testID="brief-none" />;

  const hidden = hiddenMetrics(userData.stealthMode);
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
      hidden: hidden.includes('readiness'),
    },
    {
      id: 'sleep',
      label: t('home.week.sleep'),
      value: day.sleep.score.value === null ? null : formatNumber(day.sleep.score.value, 0, language),
      unit: '%',
      tone: 'purple',
      explain: { term: 'sleepScore', index, shown: { value: null, unit: null, reason: day.sleep.score.reason } },
      hidden: hidden.includes('sleepScore'),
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
  const countdown = eventStatus(userData.event, todayIso(new Date()));
  const plan = morningPlan(t, language, days, index, userData, userData.journalQuestions, loadTargetsHidden(userData.pregnancyPrefs, cycle), countdown, hidden, wake?.minutes ?? null);

  return (
    <BriefShell switcher={switcher} testID="morning-brief" title={t('home.brief')} tint="community" icon="sun" iconColor={colors.gold} heading={heading} sub={<StatChips stats={stats} />}>
      <AppText variant="section">
        {t('brief.todaysPlan')}
      </AppText>
      {plan.length > 0 ? (
        <PlanCard items={plan} testID="brief-plan" onWhy={() => setWhy(feelingFirst(userData, day.day))} />
      ) : (
        <Card>
          <AppText variant="body" muted>
            {t('home.briefEmpty')}
          </AppText>
        </Card>
      )}
      <StoodOutRow days={days} index={index} />
      <CoachAsk question={morningQuestion(t, days, index, hidden)} testID="brief-ask" />
      <LevelNote level={PARITY.readiness} text={t('home.briefNote')} />
      {why === null ? null : <WhyEasySheet feeling={why} days={days} index={index} onClose={() => setWhy(null)} />}
    </BriefShell>
  );
}
