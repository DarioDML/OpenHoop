import { useMemo } from 'react';
import { View } from 'react-native';

import { formatMonthYear, LOAD_DAY_MIN } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { wearStreak } from '@/data/derived';
import { mergeStoryDays } from '@/data/lookBack/storyDays';
import { bodyAgeSummary, SLEEP_STREAK_MIN, type BodyAgeSummary } from '@/data/profileSummary';
import { termName } from '@/data/terms';
import type { Language } from '@/data/types';
import { initialOf } from '@/data/userData';
import { countKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { useT } from '@/i18n/useT';
import { formatNumber, todayIso } from '@/lib/format';
import { displayLoadThreshold } from '@/lib/loadDisplay';
import { AppText } from '@/ui/AppText';
import type { ChipTone } from '@/ui/Chip';
import { latestShareHref } from '@/ui/daily/shareTarget';
import { MetricName } from '@/ui/explain/MetricName';
import { Icon, type IconName } from '@/ui/Icon';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { lookBackRow, rowSubtitle } from '@/ui/lookBack/rowState';
import { tile } from '@/ui/manage/tiles';
import { Num } from '@/ui/Num';
import { GridTile, StatGrid } from '@/ui/StatGrid';
import { radius, spacing, useTheme } from '@/ui/theme';

import type { ProfileStats } from './profileStats';

function compact(value: number, language: Language): string {
  if (value >= 1_000_000) return `${formatNumber(value / 1_000_000, 1, language)}M`;
  if (value >= 10_000) return `${formatNumber(Math.round(value / 1000), 0, language)}k`;
  return formatNumber(value, 0, language);
}

function bodyAgeChip(t: TFunction, summary: BodyAgeSummary, language: Language): { label: string; tone: ChipTone } | null {
  if (summary.kind !== 'value' || summary.ageYears === null) return null;
  const diff = summary.ageYears - summary.value;
  if (Math.abs(diff) < 0.05) return { label: t('profile.bodyAge.same'), tone: 'neutral' };
  const years = formatNumber(Math.abs(diff), 1, language);
  return diff > 0 ? { label: t('profile.bodyAge.younger', { years }), tone: 'positive' } : { label: t('profile.bodyAge.older', { years }), tone: 'warning' };
}

function bodyAgeValue(summary: BodyAgeSummary, language: Language): string | null {
  return summary.kind === 'value' ? formatNumber(summary.value, 1, language) : null;
}

export function ProfileMenuRow() {
  const { userData } = useAppData();
  const { t } = useT();
  const { colors } = useTheme();
  const initial = initialOf(userData.name);
  return (
    <ListRow
      title={userData.name ?? t('profile.noName')}
      subtitle={t('you.menu.profileSub')}
      href="/you/edit"
      leading={
        <View style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: colors.surface3, alignItems: 'center', justifyContent: 'center' }}>
          {initial ? (
            <AppText variant="bodyStrong" testID="profile-initial">
              {initial}
            </AppText>
          ) : (
            <Icon name="user" color={colors.textSoft} size={22} />
          )}
        </View>
      }
      testID="profile-edit"
    />
  );
}

export function ProgressContent({ stats: { stats, level, runs } }: { stats: ProfileStats }) {
  const { days, userData, profile, device, labResults, strength, activities, vendorData, healthConnect } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const bodyAge = bodyAgeSummary(days, labResults, profile, strength.sessions, activities, todayIso(new Date(Date.now())));
  const fmt = (v: number): string => formatNumber(v, 0, language);
  const since = stats.memberSince ? t('profile.since', { month: formatMonthYear(stats.memberSince, language) }) : null;
  const band = device.model ? t('profile.band', { model: device.model }) : null;
  const subtitle = [since, band].filter((part): part is string => part !== null).join(' · ');
  const lastIndex = Math.max(0, days.length - 1);
  const hcSteps = healthConnect.state.steps;
  const storyDays = useMemo(() => mergeStoryDays({ days, activities, strength: strength.sessions, vendor: vendorData, hcSteps }), [days, activities, strength.sessions, vendorData, hcSteps]);
  const lookBack = lookBackRow(storyDays, todayIso(new Date(Date.now())), userData.yearStory);
  const lookBackSubtitle = rowSubtitle(t, language, lookBack);
  const shareHref = latestShareHref(days, activities);

  const streakRow = (icon: IconName, color: string, label: string, value: number, testID: string) => (
    <ListRow
      key={testID}
      title={label}
      leading={<Icon name={icon} color={color} size={22} />}
      right={
        <Num size={24} testID={`${testID}-value`}>
          {fmt(value)}
        </Num>
      }
      testID={testID}
    />
  );

  return (
    <View style={{ gap: spacing.md }} testID="profile-card">
      <StatGrid>
        <GridTile
          label={t('profile.bodyAge.title')}
          value={bodyAgeValue(bodyAge, language)}
          missing={bodyAge.kind === 'missing' ? t(`profile.bodyAge.missing.${bodyAge.reason}`) : undefined}
          chip={bodyAgeChip(t, bodyAge, language)}
          caption={bodyAge.kind === 'value' ? t(`profile.bodyAge.source.${bodyAge.source}`) : undefined}
          href="/health/body-age"
          testID="profile-body-age"
        />
        <GridTile
          label={termName('level', t)}
          value={String(level.level)}
          chip={{ label: level.toNext === null ? t('profile.level.top') : level.toNext === 1 ? t('profile.level.toNext.one', { next: level.level + 1 }) : t('profile.level.toNext.other', { points: level.toNext, next: level.level + 1 }), tone: 'gold' }}
          caption={t('profile.level.points', { points: level.points, max: level.maxPoints, unlocked: level.unlocked, total: level.total })}
          header={<MetricName target={{ term: 'level', index: lastIndex, shown: { value: String(level.level), unit: null, reason: null } }} testID="profile-level-name" />}
          testID="profile-level"
        />
      </StatGrid>

      <ListGroup>
        <ListRow
          title={t('profile.achievements')}
          subtitle={t('profile.achievementsUnlocked', { unlocked: level.unlocked, total: level.total })}
          href="/you/achievements"
          icon={{ icon: 'trophy', color: colors.gold, background: colors.goldSoft }}
          testID="profile-achievements"
        />
        <ListRow
          title={t('lookBack.row.title')}
          subtitle={lookBackSubtitle}
          href="/you/looking-back"
          icon={{ icon: 'report', color: colors.info, background: colors.infoSoft }}
          testID="profile-looking-back"
        />
      </ListGroup>

      <CapHeader title={t('you.progress.reports')} />
      <ListGroup>
        <ListRow icon={tile(colors, 'report', 'plain')} title={t('more.reports')} subtitle={t('you.progress.weekSub')} href={{ pathname: '/week', params: { range: 'week' } }} testID="you-reports" />
        <ListRow icon={tile(colors, 'calendar', 'plain')} title={t('plan.monthly.title')} subtitle={t('you.progress.monthSub')} href={{ pathname: '/week', params: { range: 'month' } }} testID="you-month-report" />
        <ListRow
          testID="community-share"
          icon={tile(colors, 'share')}
          title={t('community.shareActivity')}
          subtitle={shareHref === null ? t('community.noActivity') : t('community.shareActivityBody')}
          href={shareHref ?? undefined}
        />
        <ListRow testID="community-report" icon={tile(colors, 'file')} title={t('community.shareReport')} subtitle={t('community.reportBody')} href="/week" />
      </ListGroup>

      <CapHeader title={t('profile.goals')} />
      <ListGroup>
        <ListRow
          title={userData.goals.length === 0 ? t('profile.noGoals') : userData.goals.map((goal) => t(`profile.goal.${goal}`)).join(', ')}
          subtitle={t('you.progress.goalsHint')}
          href="/you/edit"
          testID={userData.goals.length === 0 ? 'profile-no-goals' : 'profile-goals'}
        />
      </ListGroup>

      <CapHeader title={t('profile.streaks.title')} />
      <ListGroup>
        {streakRow('flame', colors.metric.streak, t('profile.streak.load', { threshold: displayLoadThreshold(LOAD_DAY_MIN) }), runs.loadDays, 'streak-load')}
        {streakRow('flame', colors.metric.readinessHigh, t('profile.streak.readiness'), runs.highReadiness, 'streak-readiness')}
        {streakRow('flame', colors.purple, t('profile.streak.sleep', { min: SLEEP_STREAK_MIN }), runs.sleepScore, 'streak-sleep')}
        {streakRow('band', colors.textMuted, t('profile.streak.data'), wearStreak(days), 'profile-streak')}
      </ListGroup>
      <AppText variant="caption" muted>
        {t('profile.streaks.note')}
      </AppText>

      <CapHeader title={t('profile.lifetime')} />
      <StatGrid>
        <GridTile label={t('profile.nights')} value={fmt(stats.nights)} testID="life-nights" />
        <GridTile label={t('profile.workouts')} value={fmt(stats.workouts)} testID="life-workouts" />
        <GridTile label={termName('steps', t)} value={compact(stats.steps, language)} accessibilityLabel={`${termName('steps', t)} ${fmt(stats.steps)}`} testID="life-steps" />
        <GridTile
          label={t('profile.hoursWorn')}
          value={stats.wornS === null ? null : fmt(Math.round(stats.wornS / 3600))}
          missing={t('profile.hoursWornMissing')}
          header={<MetricName target={{ term: 'wearTime', index: lastIndex, shown: null }} label={t('profile.hoursWorn')} testID="life-worn-name" />}
          testID="life-worn"
        />
      </StatGrid>
      <AppText variant="caption" muted>
        {t(countKey(stats.daysTracked, 'profile.lifetimeNoteOne', 'profile.lifetimeNote'), { days: stats.daysTracked })}
      </AppText>
      {subtitle !== '' ? (
        <AppText variant="caption" muted testID="profile-since">
          {subtitle}
        </AppText>
      ) : null}
    </View>
  );
}
