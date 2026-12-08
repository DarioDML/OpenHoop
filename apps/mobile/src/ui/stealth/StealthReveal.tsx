import { createContext, useContext, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { withStealthEnabled, type StealthMetric } from '@/data/stealth';
import { termName, type TermId } from '@/data/termNames';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { spacing } from '@/ui/theme';

interface Reveal {
  revealed: readonly StealthMetric[];
  reveal: (metric: StealthMetric) => void;
}

const RevealContext = createContext<Reveal>({ revealed: [], reveal: () => undefined });

/** Scopes "Show it this once" to one visit of a score page. */
export function StealthReveal({ children }: { children: ReactNode }): ReactElement {
  const [revealed, setRevealed] = useState<StealthMetric[]>([]);
  const value = useMemo<Reveal>(() => ({ revealed, reveal: (metric) => setRevealed((current) => (current.includes(metric) ? current : [...current, metric])) }), [revealed]);
  return <RevealContext.Provider value={value}>{children}</RevealContext.Provider>;
}

export function useRevealed(): readonly StealthMetric[] {
  return useContext(RevealContext).revealed;
}

const TERM: Readonly<Record<StealthMetric, TermId>> = { readiness: 'readiness', load: 'load', sleepScore: 'sleepScore', stress: 'stress' };
const BODY: Readonly<Record<StealthMetric, TranslationKey>> = {
  readiness: 'stealth.detail.bodyMorning',
  sleepScore: 'stealth.detail.bodyMorning',
  load: 'stealth.detail.bodyDay',
  stress: 'stealth.detail.bodyDay',
};

export function HiddenScoreCard({ metric, testID }: { metric: StealthMetric; testID?: string }): ReactElement {
  const { t } = useT();
  const { userData, updateUserData } = useAppData();
  const { reveal } = useContext(RevealContext);
  return (
    <Card style={{ gap: spacing.md }} testID={testID ?? `stealth-hidden-${metric}`}>
      <AppText variant="title" accessibilityRole="header">
        {t('stealth.detail.title', { name: termName(TERM[metric], t) })}
      </AppText>
      <AppText variant="body" soft>
        {t(BODY[metric])}
      </AppText>
      <View style={{ gap: spacing.sm }}>
        <Button label={t('stealth.detail.showOnce')} variant="soft" icon="eye" onPress={() => reveal(metric)} testID={`stealth-show-${metric}`} />
        <Button
          label={t('stealth.detail.turnOff')}
          variant="tertiary"
          onPress={() => void updateUserData({ stealthMode: withStealthEnabled(userData.stealthMode, false, Date.now()) })}
          testID={`stealth-off-${metric}`}
        />
      </View>
    </Card>
  );
}
