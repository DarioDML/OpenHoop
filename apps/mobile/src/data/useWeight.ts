import { currentWeight, type CurrentWeight } from './bodyComposition';
import { useAppData } from './context';

export function useCurrentWeight(): CurrentWeight | null {
  const { bodyMeasurements, userData } = useAppData();
  return currentWeight(bodyMeasurements, userData.weightKg);
}

export function useWeightKg(): number | null {
  return useCurrentWeight()?.kg ?? null;
}
