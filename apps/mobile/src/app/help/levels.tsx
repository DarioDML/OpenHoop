import type { ReactElement } from 'react';

import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { LevelsCard } from '@/ui/help/LevelsCard';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { tile } from '@/ui/manage/tiles';
import { useTheme } from '@/ui/theme';

export default function LevelsScreen(): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <SettingsPage title={t('youHelp.levels')} testID="help-levels-page">
      <AppText variant="body" soft>
        {t('youHelp.levelsIntro')}
      </AppText>
      <LevelsCard testID="help-levels-list" />
      <ListGroup>
        <ListRow icon={tile(colors, 'target', 'info')} title={t('set.accuracyReport')} subtitle={t('youHelp.accuracySub')} href="/you/accuracy" testID="help-levels-accuracy" />
      </ListGroup>
    </SettingsPage>
  );
}
