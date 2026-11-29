import Constants from 'expo-constants';
import { useState } from 'react';
import { Platform } from 'react-native';

import { useT } from '@/i18n/useT';
import { Sheet } from '@/ui/Sheet';

import { AboutPanel } from '../AboutPanel';
import { SettingsGroup, type SettingBindings, type SettingFilter } from '../SettingRowView';
import { SupportPanel } from '../SupportPanel';

type Open = 'about' | 'support' | null;

export function AboutSettings({ show }: { show: SettingFilter }) {
  const { t } = useT();
  const [open, setOpen] = useState<Open>(null);
  const version = Constants.expoConfig?.version ?? '0';
  const build = (Platform.OS === 'ios' ? Constants.expoConfig?.ios?.buildNumber : Constants.expoConfig?.android?.versionCode) ?? null;

  const bindings: SettingBindings = {
    about: { kind: 'press', sub: t('more.aboutBody', { version }), onPress: () => setOpen('about') },
    support: { kind: 'press', onPress: () => setOpen('support') },
    version: { kind: 'info', value: build === null ? version : `${version} (${build})` },
  };

  return (
    <SettingsGroup section="about" show={show} bindings={bindings}>
      <Sheet visible={open === 'about'} onClose={() => setOpen(null)} title={t('settings.about')} testID="about-sheet">
        <AboutPanel />
      </Sheet>
      <Sheet visible={open === 'support'} onClose={() => setOpen(null)} title={t('aboutx.support')} testID="support-sheet">
        <SupportPanel />
      </Sheet>
    </SettingsGroup>
  );
}
