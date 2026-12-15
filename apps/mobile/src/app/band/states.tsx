import { useT } from '@/i18n/useT';
import { StatesBoard } from '@/ui/band/StatesBoard';
import { SettingsPage } from '@/ui/manage/SettingsPage';

export default function BandStatesScreen() {
  const { t } = useT();
  return (
    <SettingsPage title={t('youBand.dev.states')} testID="band-states">
      <StatesBoard />
    </SettingsPage>
  );
}
