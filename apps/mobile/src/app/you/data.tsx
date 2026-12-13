import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { termName } from '@/data/terms';
import type { SettingsFile } from '@/data/settingsFile/file';
import { splitSettingsFile } from '@/data/settingsFile/read';
import { splitSampleFiles, type SampleFilesResult } from '@/data/sampleFiles';
import type { FileReport } from '@/data/vendorExport/parse';
import { pickVendorFiles } from '@/data/vendorExport/pickFiles';
import { previewCounts, totalBytes, vendorFrom } from '@/data/vendorExport/preview';
import { parseVendorSources, type SourceFile } from '@/data/vendorExport/sources';
import type { VendorImportResult } from '@/data/vendorExport/summary';
import { storedTotal } from '@/data/vendorExport/view';
import type { ExportContent } from '@/data/exportData';
import type { TranslationKey } from '@/i18n';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { openTab } from '@/lib/openTab';
import { isIos } from '@/lib/platform';
import { AppText } from '@/ui/AppText';
import { BigStatRow, BigStatTile } from '@/ui/BigStat';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { RowStatus, ToggleRow } from '@/ui/manage/rows';
import { Sheet } from '@/ui/Sheet';
import { Chip } from '@/ui/Chip';
import { SettingsFileCard } from '@/ui/manage/SettingsFileCard';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { sizeParts } from '@/ui/manage/storageFormat';
import { tile } from '@/ui/manage/tiles';
import { ImportResultCard, VendorHistory } from '@/ui/manage/VendorImport';
import { lastCopyText } from '@/ui/backup/format';
import { StorageTiles } from '@/ui/settings/StorageTiles';
import { radius, spacing, useTheme } from '@/ui/theme';

const EXPORTS: ReadonlyArray<{ content: ExportContent; title: TranslationKey; body: TranslationKey }> = [
  { content: 'csv', title: 'privacy.export.csv', body: 'privacy.export.csvBody' },
  { content: 'json', title: 'privacy.export.json', body: 'privacy.export.jsonBody' },
  { content: 'database', title: 'privacy.export.database', body: 'privacy.export.databaseBody' },
  { content: 'all', title: 'privacy.export.all', body: 'settings.exportBody' },
];

const KEPT_EXPORT = { content: 'kept', title: 'privacy.export.kept', body: 'privacy.export.keptBody' } as const;

function ExportRows() {
  const { t } = useT();
  const { colors } = useTheme();
  const { exportData, exportDays, exportSettings, backup } = useAppData();
  const rows = backup.kept.length > 0 ? [...EXPORTS, KEPT_EXPORT] : EXPORTS;
  const [exporting, setExporting] = useState<ExportContent | 'days' | 'settings' | null>(null);
  const [withSettings, setWithSettings] = useState(false);
  const [daysPrivacy, setDaysPrivacy] = useState(false);
  const run = async (content: ExportContent | 'days' | 'settings'): Promise<void> => {
    if (exporting !== null) return;
    setExporting(content);
    try {
      if (content === 'days') await exportDays();
      else if (content === 'settings') await exportSettings();
      else if (withSettings) await exportData(content, { withSettings });
      else await exportData(content);
    } finally {
      setExporting(null);
    }
  };
  const writeDays = (): void => {
    setDaysPrivacy(false);
    void run('days');
  };
  return (
    <>
      <ListGroup>
        <ToggleRow
          title={t('privacy.export.withSettings')}
          subtitle={t('privacy.export.withSettingsBody')}
          value={withSettings}
          onChange={setWithSettings}
          disabled={exporting !== null}
          testID="export-with-settings"
        />
        {rows.map((item) => (
          <ListRow
            key={item.content}
            icon={tile(colors, 'import', 'plain')}
            title={t(item.title)}
            subtitle={exporting === item.content ? t('privacy.export.busy') : t(item.body)}
            onPress={() => void run(item.content)}
            disabled={exporting !== null}
            testID={item.content === 'all' ? 'export-button' : `export-${item.content}`}
          />
        ))}
        <ListRow
          icon={tile(colors, 'import', 'plain')}
          title={t('privacy.export.settings')}
          subtitle={exporting === 'settings' ? t('privacy.export.busy') : t('privacy.export.settingsBody')}
          onPress={() => void run('settings')}
          disabled={exporting !== null}
          testID="export-settings"
        />
        <ListRow
          icon={tile(colors, 'import', 'plain')}
          title={t('privacy.export.days')}
          subtitle={exporting === 'days' ? t('privacy.export.busy') : t('privacy.export.daysBody')}
          onPress={() => setDaysPrivacy(true)}
          disabled={exporting !== null}
          testID="export-days"
        />
      </ListGroup>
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
      <AppText variant="caption" muted>
        {t('settings.exportWarning')}
      </AppText>
      <AppText variant="caption" muted>
        {t('privacy.export.settingsHolds')}
      </AppText>
    </>
  );
}

interface Picked {
  files: SourceFile[];
  rejected: FileReport[];
}

function PickedFileCard({ picked, usable }: { picked: Picked; usable: boolean }) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const size = sizeParts(totalBytes(picked.files), language);
  const names = (picked.files.length > 0 ? picked.files : picked.rejected).map((file) => file.name);
  const first = names[0];
  const name = names.length === 1 && first !== undefined ? first : t('import.pickedMany', { count: names.length });
  return (
    <Card testID="import-file" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <View style={{ width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="journal" color={colors.text} size={20} />
      </View>
      <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
        <AppText variant="cardTitle">
          {name}
        </AppText>
        <AppText variant="label" muted>
          {t('import.picked', { size: size.value, unit: size.unit })}
        </AppText>
      </View>
      <Icon name={usable ? 'check' : 'alert'} color={usable ? colors.positive : colors.warning} size={24} strokeWidth={2.25} />
    </Card>
  );
}

export default function DataScreen() {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { importVendorFiles, importSampleFiles, userData, updateUserData, updateSettings, clearNotice, settings, backup, vendorData } = useAppData();
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [result, setResult] = useState<VendorImportResult | null>(null);
  const [sampleResult, setSampleResult] = useState<SampleFilesResult | null>(null);
  const [settingsFile, setSettingsFile] = useState<{ file: SettingsFile; pick: number } | null>(null);
  const use = userData.vendorUse;
  const fromDay = use.history ? null : settings.ownerSince;
  const parsed = useMemo(() => (picked === null ? null : parseVendorSources(picked.files)), [picked]);
  const preview = parsed === null ? null : previewCounts(vendorFrom(parsed.data, fromDay));
  const found = parsed === null ? null : previewCounts(parsed.data);
  const problems = parsed === null || picked === null ? [] : [...picked.rejected, ...parsed.files.filter((file) => file.problem !== null)];
  const ownCopy = problems.some((file) => file.problem === 'openhoop-copy');

  const choose = async (): Promise<void> => {
    setBusy(true);
    try {
      const next = await pickVendorFiles();
      if (!next.picked) return;
      const found = splitSettingsFile(next.files, new Date());
      const split = splitSampleFiles(found.rest);
      setSettingsFile((before) => (found.settings === null ? null : { file: found.settings, pick: (before?.pick ?? 0) + 1 }));
      setResult(null);
      setSampleResult(split.samples.length > 0 ? await importSampleFiles(split.samples) : null);
      if (split.rest.length === 0 && next.rejected.length === 0) {
        setPicked(null);
        return;
      }
      setPicked({ files: split.rest, rejected: next.rejected });
    } catch {
      setPicked(null);
    } finally {
      setBusy(false);
    }
  };

  const runImport = async (): Promise<void> => {
    if (picked === null) return;
    setBusy(true);
    try {
      const done = await importVendorFiles(picked.files, picked.rejected, { fromDay });
      setResult(done);
      if (done !== null) setPicked(null);
    } finally {
      setBusy(false);
    }
  };

  const openApp = async (): Promise<void> => {
    try {
      await updateSettings({ dataSource: 'band' });
      clearNotice();
      if (!(await updateUserData({ onboardingDone: true }))) return;
    } catch {
      return;
    }
    openTab('/');
  };

  return (
    <SettingsPage title={t('set.importExport')} tint="neutral" notice testID="import-export">
      {settingsFile === null ? null : <SettingsFileCard key={settingsFile.pick} file={settingsFile.file} onClose={() => setSettingsFile(null)} />}
      {picked === null || found === null || preview === null ? (
        <>
          <Card style={{ gap: spacing.sm }} testID="import-how">
            <AppText variant="bodyStrong">{t('import.how.title')}</AppText>
            <AppText variant="label" muted>
              {t('import.how.body')}
            </AppText>
            <AppText variant="label" muted>
              {t('import.formats')}
            </AppText>
            <AppText variant="label" muted>
              {t('import.samples.formats')}
            </AppText>
            <AppText variant="label" muted>
              {t('import.settings.formats')}
            </AppText>
            <Button label={busy ? t('import.choosing') : t('import.choose')} onPress={() => void choose()} disabled={busy} testID="import-choose" />
          </Card>
          <Card style={{ gap: 6 }}>
            <AppText variant="bodyStrong">{t('privacy.import.useTitle')}</AppText>
            <AppText variant="label" muted>
              {t('privacy.import.useBody')}
            </AppText>
          </Card>
        </>
      ) : (
        <>
          <PickedFileCard picked={picked} usable={found.days > 0} />
          <CapHeader title={t('import.found')} />
          <BigStatRow>
            <BigStatTile label={termName('readiness', t)} value={String(found.cycles)} testID="found-cycles" />
            <BigStatTile label={t('import.found.sleeps')} value={String(found.sleeps)} testID="found-sleeps" />
          </BigStatRow>
          <BigStatRow>
            <BigStatTile label={t('import.found.workouts')} value={String(found.workouts)} testID="found-workouts" />
            <BigStatTile label={t('import.found.journal')} value={String(found.journalDays)} testID="found-journal" />
          </BigStatRow>
          {problems.length > 0 ? (
            <View style={{ gap: 2 }} testID="import-problems">
              <AppText variant="label" muted>
                {t('import.problems')}
              </AppText>
              {problems.map((file, index) => (
                <AppText key={`${file.name}-${index}`} variant="caption" muted>
                  {t('import.file.problem', { name: file.name, problem: t(`import.problem.${file.problem ?? 'unreadable'}`) })}
                </AppText>
              ))}
            </View>
          ) : null}
          {ownCopy ? (
            <Card style={{ gap: spacing.sm }} testID="import-own-copy">
              <AppText variant="bodyStrong">{t('import.ownCopy.title')}</AppText>
              <AppText variant="label" muted>
                {t('import.ownCopy.body')}
              </AppText>
              <Button label={t('copy.restore')} icon="download" onPress={() => router.push('/you/copy/restore')} testID="import-own-copy-restore" />
            </Card>
          ) : found.days === 0 ? (
            <AppText variant="label" color={colors.warning} testID="import-nothing">
              {t('import.nothingFound')}
            </AppText>
          ) : null}

        </>
      )}

      <CapHeader title={t('import.useFor')} />
      <ListGroup>
        <ToggleRow
          title={t('import.use.accuracy')}
          subtitle={t('import.use.accuracyBody')}
          value={use.accuracy}
          onChange={(accuracy) => void updateUserData({ vendorUse: { ...use, accuracy } })}
          testID="use-accuracy"
        />
        <ToggleRow
          title={t('import.use.history')}
          subtitle={t('import.use.historyBody')}
          value={use.history}
          onChange={(history) => void updateUserData({ vendorUse: { ...use, history } })}
          testID="use-history"
        />
      </ListGroup>
      {use.history ? null : (
        <AppText variant="caption" muted testID="import-from-day">
          {settings.ownerSince === null ? t('import.use.historyNoStart') : t('import.use.historyOff', { day: settings.ownerSince })}
        </AppText>
      )}

      <Card style={{ flexDirection: 'row', gap: spacing.md, backgroundColor: colors.positiveSoft }}>
        <Icon name="lock" color={colors.positive} size={20} />
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="bodyStrong" color={colors.positive}>
            {t('privacy.import.localTitle')}
          </AppText>
          <AppText variant="body" soft>
            {t('privacy.import.localBody')}
          </AppText>
        </View>
      </Card>

      {picked !== null && preview !== null ? (
        <View style={{ gap: spacing.sm }}>
          <Button
            label={busy ? t('import.importing') : t(countKey(preview.days, 'import.importDaysOne', 'import.importDays'), { count: preview.days })}
            icon="import"
            onPress={() => void runImport()}
            disabled={busy || preview.days === 0}
            testID="import-run"
          />
          <Button label={t('import.chooseOther')} variant="tertiary" onPress={() => void choose()} disabled={busy} testID="import-choose-other" />
        </View>
      ) : null}

      {sampleResult === null ? null : (
        <Card style={{ gap: 6 }} testID="import-samples-result">
          <AppText variant="bodyStrong">{t('import.samples.title')}</AppText>
          <AppText variant="label" muted>
            {t('import.samples.done', { added: sampleResult.added, present: sampleResult.present, skipped: sampleResult.skipped })}
          </AppText>
        </Card>
      )}
      {userData.onboardingDone || storedTotal(vendorData) === 0 ? null : (
        <Card style={{ gap: spacing.sm }} testID="import-without-band">
          <AppText variant="bodyStrong">{t('import.withoutBand.title')}</AppText>
          <AppText variant="label" muted>
            {t('import.withoutBand.body', { you: t('you.title'), lookBack: t('lookBack.row.title') })}
          </AppText>
          <Button label={t('import.withoutBand.open')} onPress={() => void openApp()} testID="import-open-app" />
        </Card>
      )}
      {result === null ? null : <ImportResultCard result={result} />}
      <VendorHistory onRemoved={() => setResult(null)} />

      {isIos() ? (
        <ListGroup>
          <ListRow
            icon={tile(colors, 'export', 'plain')}
            title={t('appSettings.integrations.appleExport')}
            subtitle={t('appSettings.integrations.appleExportBody')}
            chip={
              <RowStatus placement="chip">
                <Chip label={t('appSettings.integrations.notBuilt')} tone="pink" small testID="apple-export-status" />
              </RowStatus>
            }
            chevron={false}
            testID="apple-export-row"
          />
        </ListGroup>
      ) : null}

      <CapHeader title={t('data.storage')} />
      <StorageTiles />

      <CapHeader title={t('settings.export')} />
      <ListGroup>
        <ListRow icon={tile(colors, 'lock', 'plain')} title={t('copy.title')} subtitle={lastCopyText(backup.lastCopy, t, language)} href="/you/copy" testID="data-copy" />
      </ListGroup>
      <ExportRows />

      <CapHeader title={t('set.donateData')} />
      <ListGroup>
        <ListRow
          icon={tile(colors, 'export', 'gold')}
          title={t('aboutx.donateData.row')}
          subtitle={t('aboutx.donateData.rowBody')}
          href="/settings/donate-data"
          testID="data-donate"
        />
      </ListGroup>
    </SettingsPage>
  );
}
