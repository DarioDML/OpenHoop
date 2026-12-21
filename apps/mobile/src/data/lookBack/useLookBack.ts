import { useEffect, useState } from 'react';

import { useAppData } from '../context';
import { lookBackInput } from './loader';
import type { LookBackInput } from './types';

export function useLookBack(): LookBackInput | null {
  const { days, activities, strength, vendorData, healthConnect, routeFor, routesFor } = useAppData();
  const hcSteps = healthConnect.state.steps;
  const sessions = strength.sessions;
  const [input, setInput] = useState<LookBackInput | null>(null);
  useEffect(() => {
    let current = true;
    lookBackInput({ days, activities, strength: sessions, vendor: vendorData, hcSteps }, routeFor, routesFor)
      .then((loaded) => {
        if (current) setInput(loaded);
      })
      .catch(() => {
        if (current) setInput(null);
      });
    return () => {
      current = false;
    };
  }, [days, activities, sessions, vendorData, hcSteps, routeFor, routesFor]);
  return input;
}
