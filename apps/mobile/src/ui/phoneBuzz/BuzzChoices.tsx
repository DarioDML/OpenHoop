import { router } from 'expo-router';
import { useState } from 'react';

import type { PhoneBuzzPrefs } from '@/data/phoneBuzz';
import type { QuietHours } from '@/data/phoneBuzzRules';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { phoneBuzzNative, type BuzzResult } from '@/lib/phoneBuzzNative';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button, Toggle } from '@/ui/controls';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { spacing } from '@/ui/theme';

interface Props {
  prefs: PhoneBuzzPrefs;
  quiet: QuietHours;
  onChange: (patch: Partial<PhoneBuzzPrefs>) => void;
}

function appsValue(count: number): TranslationKey {
  if (count === 0) return 'buzz.apps.none';
  return count === 1 ? 'buzz.apps.one' : 'buzz.apps.many';
}

export function BuzzChoices({ prefs, quiet, onChange }: Props) {
  const { t } = useT();
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<BuzzResult | null>(null);

  const test = async (): Promise<void> => {
    setTesting(true);
    setResult(null);
    setResult(await phoneBuzzNative.test().catch((): BuzzResult => 'no-band'));
    setTesting(false);
  };

  return (
    <>
      <ListGroup title={t('buzz.pick.title')}>
        <ListRow
          title={t('buzz.calls')}
          subtitle={t('buzz.calls.sub')}
          right={<Toggle label={t('buzz.calls')} value={prefs.calls} onChange={(calls) => onChange({ calls })} testID="phone-buzz-calls" />}
        />
        <ListRow
          title={t('buzz.callsInQuiet')}
          subtitle={t('buzz.callsInQuiet.sub', { from: quiet.quietStart, until: quiet.quietEnd })}
          disabled={!prefs.calls}
          right={
            <Toggle
              label={t('buzz.callsInQuiet')}
              value={prefs.callsInQuiet}
              disabled={!prefs.calls}
              onChange={(callsInQuiet) => onChange({ callsInQuiet })}
              testID="phone-buzz-calls-in-quiet"
            />
          }
        />
        <ListRow
          title={t('buzz.alarms')}
          subtitle={t('buzz.alarms.sub')}
          right={<Toggle label={t('buzz.alarms')} value={prefs.alarms} onChange={(alarms) => onChange({ alarms })} testID="phone-buzz-alarms" />}
        />
        <ListRow
          title={t('buzz.apps')}
          subtitle={t('buzz.apps.sub')}
          value={t(appsValue(prefs.apps.length), { count: prefs.apps.length })}
          onPress={() => router.push('/settings/phone-buzz-apps')}
          testID="phone-buzz-apps"
        />
      </ListGroup>

      <Card style={{ gap: spacing.md }}>
        <Button label={t(testing ? 'buzz.testing' : 'buzz.test')} variant="soft" disabled={testing} onPress={() => void test()} testID="phone-buzz-test" />
        {result === null ? null : (
          <AppText variant="label" accessibilityLiveRegion="polite" testID="phone-buzz-test-result">
            {t(`buzz.result.${result}`)}
          </AppText>
        )}
      </Card>

      <Card style={{ gap: spacing.sm }}>
        <AppText variant="cardTitle">{t('buzz.when.title')}</AppText>
        <AppText variant="body" soft>
          {t('buzz.when.body')}
        </AppText>
      </Card>
    </>
  );
}
