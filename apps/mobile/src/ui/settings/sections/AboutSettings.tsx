import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { useT } from '@/i18n/useT';

import type { SectionKit } from '../SettingRowView';

export function appVersionText(): string {
  const version = Constants.expoConfig?.version ?? '0';
  const build = (Platform.OS === 'ios' ? Constants.expoConfig?.ios?.buildNumber : Constants.expoConfig?.android?.versionCode) ?? null;
  return build === null ? version : `${version} (${build})`;
}

export function useAboutSettings(): SectionKit {
  const { t } = useT();
  const version = Constants.expoConfig?.version ?? '0';
  return {
    bindings: {
      about: { kind: 'info', sub: t('more.aboutBody', { version }) },
      version: { kind: 'info', value: appVersionText() },
    },
  };
}
