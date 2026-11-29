import { SettingsGroup, type SettingFilter } from '../SettingRowView';

export function AccuracySettings({ show }: { show: SettingFilter }) {
  return <SettingsGroup section="accuracy" show={show} bindings={{}} />;
}
