import { WalkingStepCounter } from '@openhoop/analytics';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { ACCEL_LSB_PER_G } from '@/data/rawLive';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/controls';
import { spacing } from '@/ui/theme';

export function WalkingSteps({ paused, now }: { paused: boolean; now: number }) {
  const { rawStreams } = useAppData();
  const { t, language } = useT();
  const [enabled, setEnabled] = useState(false);
  const [reading, setReading] = useState<{ total: number; at: number } | null>(null);

  useEffect(() => {
    if (!enabled || paused) return undefined;
    const counter = new WalkingStepCounter();
    return rawStreams.watchWalking((second) => {
      const added = counter.add(second, ACCEL_LSB_PER_G);
      if (added === null) return;
      const at = Date.now() / 1000;
      setReading((previous) => ({ total: (previous?.total ?? 0) + added, at }));
    });
  }, [enabled, paused, rawStreams]);

  const missing = enabled && !paused && (reading === null || now - reading.at > 5);
  return (
    <View style={{ alignItems: 'center', gap: spacing.sm }}>
      {reading !== null ? (
        <AppText variant="name" testID="walking-estimate">
          {t('activity.walking.steps', { count: formatNumber(reading.total, 0, language) })}
        </AppText>
      ) : null}
      <AppText variant="caption" muted style={{ textAlign: 'center' }}>
        {t(missing ? 'activity.walking.waiting' : 'activity.walking.note')}
      </AppText>
      <Button
        compact
        variant="soft"
        disabled={paused}
        label={t(enabled ? 'activity.walking.off' : 'activity.walking.on')}
        onPress={() => setEnabled(!enabled)}
        testID="walking-toggle"
      />
    </View>
  );
}
