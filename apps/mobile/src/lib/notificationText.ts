import type { Language } from '@/data/types';
import { countKey, translate } from '@/i18n';

import { formatNumber } from './format';
import { formatLoad } from './loadDisplay';
import { BATTERY_SILENCE_MS, type AlertPayload } from './notificationPlan';

const SLIDES_PER_MINUTE = 6;

export interface AlertText {
  title: string;
  body: string;
}

export interface AlertActions {
  actions?: { open: string; later: string };
}

export function alertActions(language: Language, alert: AlertPayload): AlertActions {
  if (alert.kind !== 'lowBattery') return {};
  return { actions: { open: translate(language, 'notif.lowBattery.open'), later: translate(language, 'notif.lowBattery.later') } };
}

export function alertText(language: Language, alert: AlertPayload): AlertText {
  if (alert.kind === 'syncFailed') {
    return { title: translate(language, 'notif.syncFailed.title'), body: translate(language, 'notif.syncFailed.body') };
  }
  if (alert.kind === 'goal') {
    return {
      title: translate(language, `notif.goal.${alert.goal}.title`),
      body: translate(language, `notif.goal.${alert.goal}.body`, { count: alert.count, target: alert.target, score: alert.scoreMin ?? 0 }),
    };
  }
  if (alert.kind === 'windDown') {
    const bed = `${Math.floor(alert.bed / 60).toString().padStart(2, '0')}:${(alert.bed % 60).toString().padStart(2, '0')}`;
    return { title: translate(language, 'planner.windDownTitle'), body: translate(language, 'planner.windDownBody', { bed }) };
  }
  if (alert.kind === 'dataAtRisk') {
    return { title: translate(language, 'notif.dataAtRisk.title'), body: translate(language, 'notif.dataAtRisk.body', { days: alert.days }) };
  }
  if (alert.kind === 'lowBattery') {
    return { title: translate(language, 'notif.lowBattery.title'), body: translate(language, 'notif.lowBattery.body', { percent: alert.percent, hours: alert.hours ?? BATTERY_SILENCE_MS / 3_600_000 }) };
  }
  if (alert.kind === 'stepsGoal') {
    return {
      title: translate(language, 'notif.goalHit.title'),
      body: translate(language, 'notif.goalHit.steps', { value: formatNumber(alert.value, 0, language), target: formatNumber(alert.target, 0, language) }),
    };
  }
  if (alert.kind === 'copyReminder') {
    return { title: translate(language, 'notif.copy.title'), body: translate(language, 'notif.copy.body', { days: alert.days }) };
  }
  if (alert.kind === 'update') {
    return { title: translate(language, 'notif.update.title', { version: alert.version }), body: translate(language, 'notif.update.body') };
  }
  if (alert.kind === 'yearStory') {
    if (alert.short) {
      return { title: translate(language, 'notif.yearStory.shortTitle', { days: alert.days }), body: translate(language, 'notif.yearStory.shortBody', { slides: alert.slides }) };
    }
    const minutes = Math.max(1, Math.round(alert.slides / SLIDES_PER_MINUTE));
    return {
      title: translate(language, 'notif.yearStory.title', { year: alert.year }),
      body: translate(language, countKey(minutes, 'notif.yearStory.bodyOne', 'notif.yearStory.body'), { slides: alert.slides, minutes }),
    };
  }
  if (alert.kind === 'coachCheckin') {
    return { title: translate(language, 'notif.coach.title'), body: translate(language, 'notif.coach.body') };
  }
  const parts: string[] = [];
  if (alert.readiness !== null) parts.push(translate(language, 'notif.digest.readiness', { value: Math.round(alert.readiness) }));
  if (alert.sleepScore !== null) parts.push(translate(language, 'notif.digest.sleep', { value: Math.round(alert.sleepScore) }));
  if (alert.load !== null) parts.push(translate(language, 'notif.digest.load', { value: formatLoad(alert.load, language) }));
  return {
    title: translate(language, 'notif.digest.title'),
    body: parts.length > 0 ? parts.join(' · ') : translate(language, alert.hidden === true ? 'notif.digest.hidden' : 'notif.digest.noData'),
  };
}
