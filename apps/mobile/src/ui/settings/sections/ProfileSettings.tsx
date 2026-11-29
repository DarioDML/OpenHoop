import { useMemo } from 'react';

import { achievements, effectiveMaxHr, levelOf } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import type { Language } from '@/data/types';
import { useCurrentWeight } from '@/data/useWeight';
import { useT } from '@/i18n/useT';
import { todayIsoDate } from '@/lib/dates';
import { formatNumber, formatShortDayIn } from '@/lib/format';
import { formatHeight, formatWeight, useUnits } from '@/lib/units';

import { SettingsGroup, type SettingBindings, type SettingFilter } from '../SettingRowView';

export function birthDateText(date: string, language: Language): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).toLocaleDateString(language === 'nl' ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function ProfileSettings({ show }: { show: SettingFilter }) {
  const { t, language } = useT();
  const { days, userData, profile, activities } = useAppData();
  const units = useUnits();
  const current = useCurrentWeight();
  const level = useMemo(() => levelOf(achievements(days, activities)), [days, activities]);
  const none = t('profile.notSet');
  const fmt = (v: number): string => formatNumber(v, 0, language);
  const height = userData.heightCm === null ? null : formatHeight(userData.heightCm, units, language);
  const weight = current === null ? null : formatWeight(current.kg, units, language);
  const loggedDay = current?.entry?.day;
  const year = new Date().getFullYear();
  const value = (text: string) => ({ kind: 'info' as const, value: text });

  const bindings: SettingBindings = {
    achievements: { kind: 'info', sub: t('profile.achievementsUnlocked', { unlocked: level.unlocked, total: level.total }) },
    name: value(userData.name ?? none),
    goals: value(userData.goals.length === 0 ? none : userData.goals.map((goal) => t(`profile.goal.${goal}`)).join(', ')),
    stepsGoal: value(userData.stepsGoal === null ? none : fmt(userData.stepsGoal)),
    heartRateZones: value(profile.zoneMode === 'custom' ? t('profile.zones.custom') : t('profile.zones.auto')),
    maxHeartRate: value(
      profile.maxHeartRate !== null
        ? `${profile.maxHeartRate} ${t('unit.bpm')}`
        : profile.birthYear !== null
          ? t('profile.maxHrFromAge', { value: Math.round(effectiveMaxHr(profile, year)) })
          : none,
    ),
    restingHeartRate: value(profile.restingHeartRate ? `${profile.restingHeartRate} ${t('unit.bpm')}` : t('profile.restingHrMeasured')),
    height: value(height === null ? none : `${height.value} ${height.unit}`.trim()),
    weight: {
      kind: 'info',
      value: weight === null ? none : `${weight.value} ${weight.unit}`,
      sub: loggedDay === undefined ? undefined : t('profile.weightLogged', { day: formatShortDayIn(loggedDay, language, todayIsoDate()) }),
    },
    sex: value(userData.sex === null ? none : t(`profile.sex.${userData.sex}`)),
    birthDate: value(profile.birthDate ? birthDateText(profile.birthDate, language) : profile.birthYear === null ? none : String(profile.birthYear)),
    wearLocation: { kind: 'info', value: userData.wearLocation === null ? t('device.wear.notSet') : t(`device.wear.${userData.wearLocation}`) },
  };

  return <SettingsGroup section="profile" show={show} bindings={bindings} />;
}
