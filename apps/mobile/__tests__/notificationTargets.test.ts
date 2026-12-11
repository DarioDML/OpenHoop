import type { AlertKind } from '@/lib/notificationPlan';
import { isAlertKind, targetOf } from '@/lib/notificationTargets';

describe('notification targets', () => {
  const cases: [AlertKind, string][] = [
    ['digest', '/brief'],
    ['goal', '/week?range=week'],
    ['stepsGoal', '/training/steps'],
    ['windDown', '/sleep/tonight'],
    ['coachCheckin', '/coach/check-in'],
    ['syncFailed', '/band'],
    ['dataAtRisk', '/band'],
    ['lowBattery', '/band'],
    ['copyReminder', '/you/data'],
    ['update', '/update'],
    ['yearStory', '/you/looking-back'],
  ];

  it.each(cases)('opens %s on %s', (kind, route) => {
    expect(targetOf(kind)).toBe(route);
  });

  it('recognises only known kinds from notification data', () => {
    expect(isAlertKind('windDown')).toBe(true);
    expect(isAlertKind('unknown')).toBe(false);
    expect(isAlertKind(3)).toBe(false);
    expect(isAlertKind(undefined)).toBe(false);
  });
});
