import type { Href } from 'expo-router';

import type { AlertKind } from './notificationPlan';

const TARGETS: Readonly<Record<AlertKind, Href>> = {
  digest: '/home/morning-brief',
  goal: '/week?range=week',
  stepsGoal: '/training/steps',
  windDown: '/sleep/tonight',
  coachCheckin: '/coach/check-in',
  syncFailed: '/band',
  dataAtRisk: '/band',
};

export function isAlertKind(value: unknown): value is AlertKind {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(TARGETS, value);
}

export function targetOf(kind: AlertKind): Href {
  return TARGETS[kind];
}
