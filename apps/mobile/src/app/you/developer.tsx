import { useMemo } from 'react';

import { changeSummary, parseBandConfig } from '@/data/bandConfig';
import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { DIAGNOSTICS_PART_BODY, DIAGNOSTICS_PART_TITLE, DIAGNOSTICS_PARTS, type DiagnosticsPart } from '@/ui/band/parts';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { SettingsGroup } from '@/ui/settings/SettingRowView';
import { useGeneralSettings } from '@/ui/settings/sections/GeneralSettings';

export default function DeveloperScreen() {
  const { t } = useT();
  const { device } = useAppData();
  const general = useGeneralSettings();
  const config = useMemo(() => parseBandConfig(device.configSnapshot), [device.configSnapshot]);
  const summary = config.status === 'ok' ? changeSummary(config.snapshot) : null;
  const configState = summary === null ? t('device.configNotRead') : t('device.configMatch', { unchanged: summary.unchanged, total: summary.total });
  const partBody = (part: DiagnosticsPart): string =>
    part === 'connection' ? t('youBand.part.connectionNow', { connection: t(`connection.${device.connection}`), lock: t(`youBand.lock.${device.lockState}`) }) : t(DIAGNOSTICS_PART_BODY[part]);

  return (
    <SettingsPage title={t('set.section.developer')} testID="developer-page">
      <AppText variant="body" soft testID="developer-intro">
        {t('youBand.dev.intro')}
      </AppText>

      <SettingsGroup ids={['dataSource']} bindings={general.bindings} />

      <CapHeader title={t('youBand.dev.bandSection')} />
      <ListGroup>
        <ListRow title={t('youBand.dev.config')} subtitle={`${t('youBand.dev.configBody')}. ${configState}`} href="/band/configuration" testID="config-row" />
        <ListRow title={t('set.rawStreams')} subtitle={t('youBand.dev.liveBody')} href={{ pathname: '/band/raw', params: { part: 'live' } }} testID="dev-live-row" />
        <ListRow title={t('bandPage.raw.title')} subtitle={t('youBand.dev.rawBody')} href={{ pathname: '/band/raw', params: { part: 'data' } }} testID="raw-row" />
      </ListGroup>

      <CapHeader title={t('youBand.dev.wrongSection')} />
      <ListGroup>
        {DIAGNOSTICS_PARTS.map((part) => (
          <ListRow key={part} title={t(DIAGNOSTICS_PART_TITLE[part])} subtitle={partBody(part)} href={{ pathname: '/band/diagnostics', params: { part } }} testID={`dev-part-${part}`} />
        ))}
      </ListGroup>

      <CapHeader title={t('youBand.dev.appSection')} />
      <ListGroup>
        <ListRow title={t('youBand.dev.states')} subtitle={t('youBand.dev.statesBody')} href="/band/states" testID="states-row" />
      </ListGroup>
    </SettingsPage>
  );
}
