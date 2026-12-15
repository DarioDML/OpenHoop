import type { ReactElement } from 'react';
import { Linking, View } from 'react-native';

import type { ParityLevel } from '@/data/types';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { REPO_URL } from '@/ui/manage/links';
import { ParityBadge } from '@/ui/ParityBadge';
import { spacing } from '@/ui/theme';

const LEVELS: ReadonlyArray<ParityLevel> = ['A', 'B', 'C', 'D'];

export function LevelsCard({ testID }: { testID?: string }): ReactElement {
  const { t } = useT();
  return (
    <Card style={{ gap: spacing.md }} testID={testID}>
      {LEVELS.map((level) => (
        <View key={level} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }} testID={testID === undefined ? undefined : `${testID}-${level}`}>
          <ParityBadge level={level} />
          <AppText variant="body" style={{ flex: 1 }}>
            {t(`level.${level}`)}
          </AppText>
        </View>
      ))}
      <Button label={t('aboutx.accuracyLink')} variant="tertiary" onPress={() => void Linking.openURL(`${REPO_URL}#readme`)} testID={testID === undefined ? undefined : `${testID}-readme`} />
    </Card>
  );
}
