import { useT } from '@/i18n/useT';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { ProgressContent } from '@/ui/settings/ProfileCard';
import { useProfileStats } from '@/ui/settings/profileStats';

export default function ProgressScreen() {
  const { t } = useT();
  const stats = useProfileStats();
  return (
    <SettingsPage title={t('set.section.progress')} testID="you-progress">
      <ProgressContent stats={stats} />
    </SettingsPage>
  );
}
