import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { useAppData, useExportProgress } from '@/data/context';
import type { ExportContent } from '@/data/exportData';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/controls';
import { ExportProgress } from '@/ui/backup/ExportProgress';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { ToggleRow } from '@/ui/manage/rows';
import { tile } from '@/ui/manage/tiles';
import { Sheet } from '@/ui/Sheet';
import { spacing, useTheme } from '@/ui/theme';

type ExportJob = ExportContent | 'days' | 'settings';

const EXPORTS: ReadonlyArray<{ content: ExportContent; title: TranslationKey; body: TranslationKey }> = [
  { content: 'csv', title: 'privacy.export.csv', body: 'privacy.export.csvBody' },
  { content: 'json', title: 'privacy.export.json', body: 'privacy.export.jsonBody' },
  { content: 'database', title: 'privacy.export.database', body: 'privacy.export.databaseBody' },
  { content: 'all', title: 'privacy.export.all', body: 'settings.exportBody' },
];

const KEPT_EXPORT = { content: 'kept', title: 'privacy.export.kept', body: 'privacy.export.keptBody' } as const;

export interface ExportActions {
  exporting: ExportJob | null;
  withSettings: boolean;
  setWithSettings: (on: boolean) => void;
  run: (job: ExportJob) => Promise<void>;
  askDays: () => void;
  daysSheet: ReactNode;
}

export function useExportActions(): ExportActions {
  const { t } = useT();
  const { exportData, exportDays, exportSettings } = useAppData();
  const [exporting, setExporting] = useState<ExportJob | null>(null);
  const [withSettings, setWithSettings] = useState(false);
  const [daysPrivacy, setDaysPrivacy] = useState(false);
  const run = async (job: ExportJob): Promise<void> => {
    if (exporting !== null) return;
    setExporting(job);
    try {
      if (job === 'days') await exportDays();
      else if (job === 'settings') await exportSettings();
      else if (withSettings) await exportData(job, { withSettings });
      else await exportData(job);
    } finally {
      setExporting(null);
    }
  };
  const writeDays = (): void => {
    setDaysPrivacy(false);
    void run('days');
  };
  const daysSheet = (
    <Sheet
      visible={daysPrivacy}
      onClose={() => setDaysPrivacy(false)}
      title={t('privacy.export.daysTitle')}
      testID="export-days-privacy"
      footer={
        <View style={{ gap: spacing.sm }}>
          <Button label={t('privacy.export.daysWrite')} onPress={writeDays} testID="export-days-write" />
          <Button label={t('common.cancel')} variant="tertiary" onPress={() => setDaysPrivacy(false)} testID="export-days-cancel" />
        </View>
      }>
      <AppText variant="body">{t('privacy.export.daysLocal')}</AppText>
      <AppText variant="body">{t('privacy.export.daysShared')}</AppText>
      <AppText variant="body" muted>
        {t('privacy.export.daysHolds')}
      </AppText>
    </Sheet>
  );
  return { exporting, withSettings, setWithSettings, run, askDays: () => setDaysPrivacy(true), daysSheet };
}

export function ExportRows() {
  const { t } = useT();
  const { colors } = useTheme();
  const { backup } = useAppData();
  const actions = useExportActions();
  const running = useExportProgress();
  const exporting = actions.exporting ?? running?.content ?? null;
  const rows = backup.kept.length > 0 ? [...EXPORTS, KEPT_EXPORT] : EXPORTS;
  return (
    <>
      <ExportProgress />
      <ListGroup>
        <ToggleRow
          title={t('privacy.export.withSettings')}
          subtitle={t('privacy.export.withSettingsBody')}
          value={actions.withSettings}
          onChange={actions.setWithSettings}
          disabled={exporting !== null}
          testID="export-with-settings"
        />
        {rows.map((item) => (
          <ListRow
            key={item.content}
            icon={tile(colors, 'import', 'plain')}
            title={t(item.title)}
            subtitle={exporting === item.content ? t('privacy.export.busy') : t(item.body)}
            onPress={() => void actions.run(item.content)}
            disabled={exporting !== null}
            testID={item.content === 'all' ? 'export-button' : `export-${item.content}`}
          />
        ))}
        <ListRow
          icon={tile(colors, 'import', 'plain')}
          title={t('privacy.export.settings')}
          subtitle={exporting === 'settings' ? t('privacy.export.busy') : t('privacy.export.settingsBody')}
          onPress={() => void actions.run('settings')}
          disabled={exporting !== null}
          testID="export-settings"
        />
        <ListRow
          icon={tile(colors, 'import', 'plain')}
          title={t('privacy.export.days')}
          subtitle={exporting === 'days' ? t('privacy.export.busy') : t('privacy.export.daysBody')}
          onPress={actions.askDays}
          disabled={exporting !== null}
          testID="export-days"
        />
      </ListGroup>
      {actions.daysSheet}
      <AppText variant="caption" muted>
        {t('settings.exportWarning')}
      </AppText>
      <AppText variant="caption" muted>
        {t('youBackup.export.settingsHolds')}
      </AppText>
    </>
  );
}
