import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { singleParam } from '@/data/dailyDerived';
import { useT } from '@/i18n/useT';
import { Segmented } from '@/ui/controls';
import { EveningReview } from '@/ui/daily/EveningReview';
import { MorningBrief } from '@/ui/daily/MorningBrief';
import { BRIEF_SLOTS, briefSlot, isBriefSlot, type BriefSlot } from '@/ui/daily/briefText';

interface Choice {
  slot: BriefSlot;
  over: string | null;
}

export default function BriefScreen() {
  const { t } = useT();
  const params = useLocalSearchParams<{ slot?: string | string[] }>();
  const requested = singleParam(params.slot);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [atOpen] = useState(() => briefSlot(new Date(), true));
  const opened = isBriefSlot(requested) ? requested : atOpen;
  const slot = choice !== null && choice.over === requested ? choice.slot : opened;
  const label: Readonly<Record<BriefSlot, string>> = { morning: t('home.brief'), evening: t('home.evening') };
  const switcher = (
    <Segmented<BriefSlot>
      wrap
      options={BRIEF_SLOTS.map((id) => ({ value: id, label: label[id], testID: `brief-slot-${id}` }))}
      value={slot}
      onChange={(next) => setChoice({ slot: next, over: requested })}
      testID="brief-slots"
    />
  );
  return slot === 'evening' ? <EveningReview switcher={switcher} /> : <MorningBrief switcher={switcher} />;
}
