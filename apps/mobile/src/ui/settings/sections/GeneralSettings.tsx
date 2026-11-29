import { useAppData } from '@/data/context';
import type { DataSource, Language, Units } from '@/data/types';
import type { OfficialAppMode } from '@/data/userData';
import { useT } from '@/i18n/useT';
import type { ThemePreference } from '@/lib/themePreference';
import { AppText } from '@/ui/AppText';

import { choice, SettingsGroup, type SettingBindings, type SettingFilter } from '../SettingRowView';

export function GeneralSettings({ show }: { show: SettingFilter }) {
  const { t } = useT();
  const { settings, userData, updateSettings, updateUserData } = useAppData();
  const officialMode = userData.officialAppMode ?? 'only';

  const bindings: SettingBindings = {
    units: choice<Units>(
      settings.units,
      [
        { value: 'metric', label: t('appSettings.units.metric') },
        { value: 'imperial', label: t('appSettings.units.imperial') },
      ],
      (units) => void updateSettings({ units }),
      { controlTestID: 'units-segmented' },
    ),
    theme: choice<ThemePreference>(
      userData.theme,
      [
        { value: 'dark', label: t('appSettings.theme.dark') },
        { value: 'light', label: t('appSettings.theme.light') },
        { value: 'system', label: t('appSettings.theme.system') },
      ],
      (theme) => void updateUserData({ theme }),
      { controlTestID: 'theme-segmented' },
    ),
    language: choice<Language>(
      settings.language,
      [
        { value: 'en', label: t('settings.lang.en') },
        { value: 'nl', label: t('settings.lang.nl') },
      ],
      (language) => void updateSettings({ language }),
      { controlTestID: 'language-segmented' },
    ),
    dataSource: choice<DataSource>(
      settings.dataSource,
      [
        { value: 'demo', label: t('settings.source.demo') },
        { value: 'band', label: t('settings.source.band') },
      ],
      (dataSource) => void updateSettings({ dataSource }),
      {
        controlTestID: 'source-segmented',
        extra: (
          <>
            <AppText variant="caption" muted testID="source-hint-band">
              {t('settings.sourceBand')}
            </AppText>
            <AppText variant="caption" muted testID="source-hint-demo">
              {t('settings.sourceHint')}
            </AppText>
          </>
        ),
      },
    ),
    officialAppMode: choice<OfficialAppMode>(
      officialMode,
      [
        { value: 'only', label: t('set.officialAppMode.only'), testID: 'official-mode-only' },
        { value: 'switch', label: t('set.officialAppMode.switch'), testID: 'official-mode-switch' },
      ],
      (officialAppMode) => void updateUserData({ officialAppMode }),
      {
        controlTestID: 'official-app-mode',
        wrap: true,
        extra: (
          <AppText variant="caption" muted testID="official-app-guide">
            {t(officialMode === 'only' ? 'onboarding.official.guideOnlyBody' : 'onboarding.official.guideSwitchBody')}
          </AppText>
        ),
      },
    ),
  };

  return <SettingsGroup section="general" show={show} bindings={bindings} />;
}
