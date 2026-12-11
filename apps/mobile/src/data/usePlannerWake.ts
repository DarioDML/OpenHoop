import type { DayRecord } from '@openhoop/core';
import { useMemo } from 'react';

import { useAppData } from './context';
import { typicalWake } from './dailyDerived';
import { alarmWakeOverrides } from './jetLag';
import { plannerWake, type PlannerWake } from './sleepDerived';

export function usePlannerWake(days: readonly DayRecord[], index: number): PlannerWake | null {
  const { userData, alarm } = useAppData();
  const { jetLagPlan, jetLagShiftAlarm } = userData;
  const overrides = useMemo(() => alarmWakeOverrides({ jetLagPlan, jetLagShiftAlarm }), [jetLagPlan, jetLagShiftAlarm]);
  return plannerWake(typicalWake(days, index)?.minutes ?? null, alarm.plan, new Date(), overrides);
}
