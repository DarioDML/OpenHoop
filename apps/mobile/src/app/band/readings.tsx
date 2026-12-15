import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { AutoSyncCard } from '@/ui/band/AutoSyncCard';
import { BandEvents, BandStatusList, BatteryTempList, FirmwareNote, HelloList } from '@/ui/band/BandReadings';
import { CapHeader } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';

export default function BandReadingsScreen() {
  const { t } = useT();
  const { settings } = useAppData();
  return (
    <SettingsPage title={t('youBand.readings.title')} testID="band-readings">
      <BandStatusList />
      <FirmwareNote />

      {settings.dataSource === 'band' ? (
        <>
          <CapHeader title={t('youBand.readings.syncSection')} />
          <AutoSyncCard />
        </>
      ) : null}

      <BandEvents />

      <CapHeader title={t('bandPage.diag.helloSection')} />
      <HelloList />

      <CapHeader title={t('bandPage.diag.tempSection')} />
      <BatteryTempList />
    </SettingsPage>
  );
}
