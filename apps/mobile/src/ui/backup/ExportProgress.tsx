import { View } from 'react-native';

import { useAppData, useExportProgress } from '@/data/context';
import type { ExportProgressView } from '@/data/types';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { BusyBar } from '@/ui/backup/parts';
import { Button } from '@/ui/controls';
import { ProgressBar } from '@/ui/daily/bits';
import { spacing, useTheme } from '@/ui/theme';

const STEP_LABEL: Record<ExportProgressView['step'], TranslationKey> = {
  waiting: 'privacy.export.step.waiting',
  tables: 'privacy.export.step.tables',
  database: 'privacy.export.step.database',
  stopping: 'privacy.export.step.stopping',
};

export function exportPercent(progress: ExportProgressView): number | null {
  return progress.fraction === null ? null : Math.round(Math.min(Math.max(progress.fraction, 0), 1) * 100);
}

/** Shows how far an export is and lets it stop; nothing at all while no export runs. */
export function ExportProgress() {
  const { t } = useT();
  const { colors } = useTheme();
  const { cancelExport } = useAppData();
  const progress = useExportProgress();
  if (progress === null) return null;
  const percent = exportPercent(progress);
  const label = t(STEP_LABEL[progress.step]);
  const text = percent === null ? label : t('privacy.export.step.percent', { step: label, percent });
  return (
    <View style={{ gap: spacing.sm }} testID="export-progress">
      {percent === null ? (
        <BusyBar testID="export-progress-busy" />
      ) : (
        <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: percent }}>
          <ProgressBar fraction={percent / 100} color={colors.accent} testID="export-progress-bar" />
        </View>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.md }}>
        <AppText variant="label" style={{ flexShrink: 1 }} testID="export-progress-text">
          {text}
        </AppText>
        {progress.step === 'stopping' ? null : (
          <Button label={t('privacy.export.cancel')} variant="tertiary" compact onPress={cancelExport} testID="export-cancel" />
        )}
      </View>
    </View>
  );
}
