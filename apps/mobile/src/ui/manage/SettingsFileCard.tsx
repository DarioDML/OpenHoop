import { useState } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { settingsNowOf } from '@/data/settingsFile/apply';
import { bandDifferences, planSettings, type SettingsFile } from '@/data/settingsFile/file';
import type { Settings } from '@/data/types';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatShortDayIn, todayIso } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { KeyValueRow } from '@/ui/manage/rows';
import { spacing, useTheme } from '@/ui/theme';

/** The start date in a file only matters to a phone that has no band of its own yet. */
function awaitsBand(settings: Settings): boolean {
  return settings.dataSource !== 'band' || settings.ownerSince === null;
}

type Progress = 'ready' | 'busy' | 'done' | 'failed';

interface Props {
  file: SettingsFile;
  onClose: () => void;
}

function BandInFile({ file }: { file: SettingsFile }) {
  const { t, language } = useT();
  const { device, settings } = useAppData();
  const { band } = file;
  if (band === null) return null;
  const label = [band.name, band.model].filter((part) => part !== null).join(' · ') || t('import.settings.bandUnnamed');
  const differences = settings.dataSource === 'band' ? bandDifferences(band, device.configSnapshot) : [];
  return (
    <View style={{ gap: 4 }} testID="settings-file-band">
      <AppText variant="bodyStrong">{t('import.settings.band')}</AppText>
      <AppText variant="label">{band.ownerSince === null ? label : t('import.settings.bandSince', { band: label, day: formatShortDayIn(band.ownerSince, language, todayIso(new Date())) })}</AppText>
      {band.ownerSince !== null && awaitsBand(settings) ? (
        <AppText variant="label" muted testID="settings-file-start">
          {t('import.settings.bandStart')}
        </AppText>
      ) : null}
      {differences.length === 0 ? null : (
        <View style={{ gap: 4 }} testID="settings-file-differences">
          <AppText variant="label" muted>
            {t('import.settings.bandDiffers')}
          </AppText>
          {differences.map(({ key, inFile, onBand: current }) => (
            <AppText key={key} variant="label">
              {t('import.settings.bandRow', { key, inFile, onBand: current })}
            </AppText>
          ))}
          <AppText variant="label" muted>
            {t('import.settings.bandNever')}
          </AppText>
        </View>
      )}
    </View>
  );
}

export function SettingsFileCard({ file, onClose }: Props) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const data = useAppData();
  const [progress, setProgress] = useState<Progress>('ready');
  const { changes } = planSettings(file, settingsNowOf(data));
  const startOnly = changes.length === 0 && (file.band?.ownerSince ?? null) !== null && awaitsBand(data.settings);

  const use = async (): Promise<void> => {
    setProgress('busy');
    setProgress((await data.applySettingsFile(file)) ? 'done' : 'failed');
  };

  if (progress === 'done') {
    return (
      <Card tone="accent" style={{ gap: spacing.sm }} testID="settings-file-done">
        <AppText variant="bodyStrong">{t('import.settings.done')}</AppText>
        <Button label={t('import.settings.close')} variant="tertiary" onPress={onClose} testID="settings-file-close" />
      </Card>
    );
  }

  return (
    <Card style={{ gap: spacing.sm }} testID="settings-file">
      <AppText variant="bodyStrong">{t('import.settings.title')}</AppText>
      {file.madeDay === null || file.appVersion === null ? null : (
        <AppText variant="label" muted>
          {t('import.settings.made', { day: formatShortDayIn(file.madeDay, language, todayIso(new Date())), version: file.appVersion })}
        </AppText>
      )}
      {changes.length === 0 ? (
        <AppText variant="label" testID="settings-file-same">
          {t('import.settings.same')}
        </AppText>
      ) : (
        <View testID="settings-file-changes">
          <AppText variant="label">{t('import.settings.changes')}</AppText>
          {changes.map(({ group, count }) => (
            <KeyValueRow
              key={group}
              label={t(`import.settings.group.${group}`)}
              value={t(countKey(count, 'import.settings.countOne', 'import.settings.count'), { count })}
              testID={`settings-file-${group}`}
            />
          ))}
        </View>
      )}
      <BandInFile file={file} />
      <AppText variant="label" muted>
        {t('import.settings.keeps')}
      </AppText>
      {progress === 'failed' ? (
        <AppText variant="label" color={colors.warning} testID="settings-file-failed">
          {t('import.settings.failed')}
        </AppText>
      ) : null}
      {changes.length === 0 && !startOnly ? null : (
        <Button
          label={progress === 'busy' ? t('import.settings.busy') : t('import.settings.use')}
          onPress={() => void use()}
          disabled={progress === 'busy'}
          testID="settings-file-use"
        />
      )}
      <Button
        label={changes.length === 0 && !startOnly ? t('import.settings.close') : t('import.settings.leave')}
        variant="tertiary"
        onPress={onClose}
        disabled={progress === 'busy'}
        testID="settings-file-leave"
      />
    </Card>
  );
}
