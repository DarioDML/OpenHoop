import { sleepProblem } from '@openhoop/analytics';
import type { ReactElement } from 'react';

import type { EditableSleep } from '@/data/sleepEditForm';
import { useT } from '@/i18n/useT';
import { unixToIsoDate } from '@/lib/dates';
import { formatClock, formatDuration } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { MetricName } from '@/ui/explain/MetricName';
import { spacing } from '@/ui/theme';

import { dayLabel } from './text';

const DAY_S = 86_400;

export function SleepAsideCard({ sleep, index, tzOffsetS }: { sleep: EditableSleep; index: number; tzOffsetS: number }): ReactElement {
  const { t, language } = useT();
  const { onset, offset } = sleep;
  const clock = formatClock(offset, tzOffsetS);
  const endDay = unixToIsoDate(offset, tzOffsetS);
  const end =
    endDay === unixToIsoDate(onset, tzOffsetS)
      ? clock
      : endDay === unixToIsoDate(onset + DAY_S, tzOffsetS)
        ? t('setAside.nextDay', { time: clock })
        : `${dayLabel(offset, tzOffsetS, language)} ${clock}`;
  const long = sleepProblem(onset, offset) !== 'end-not-after-start';
  return (
    <Card tone="outline" testID="edit-aside" style={{ gap: spacing.md }}>
      <MetricName
        target={{ term: 'setAside', index, shown: null }}
        label={t(sleep.kind === 'nap' ? 'setAside.sleep.titleNap' : 'setAside.sleep.titleNight')}
        variant="cardTitle"
        testID="edit-aside-name"
      />
      <AppText variant="body" soft testID="edit-aside-why">
        {long ? t('setAside.sleep.long', { start: formatClock(onset, tzOffsetS), end, duration: formatDuration(t, offset - onset) }) : t('setAside.why.ends-first')}
      </AppText>
      <AppText variant="body" muted>
        {t('setAside.sleep.kept')}
      </AppText>
    </Card>
  );
}
