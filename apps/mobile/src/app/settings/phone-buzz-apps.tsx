import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';

import { useAppData } from '@/data/context';
import { MAX_BUZZ_APPS } from '@/data/phoneBuzz';
import { useT } from '@/i18n/useT';
import { phoneBuzzNative, type InstalledApp } from '@/lib/phoneBuzzNative';
import { AppText } from '@/ui/AppText';
import { Toggle } from '@/ui/controls';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { SearchField } from '@/ui/SearchField';
import { useTheme } from '@/ui/theme';

interface PickableApp {
  packageName: string;
  label: string;
  icon: string | null;
}

function pickable(installed: readonly InstalledApp[], chosen: readonly string[], locale: string): PickableApp[] {
  const known = new Set(installed.map((app) => app.packageName));
  const gone = chosen.filter((name) => !known.has(name)).map((name) => ({ packageName: name, label: name, icon: null }));
  const picked = new Set(chosen);
  return [...installed, ...gone].sort(
    (a, b) => Number(picked.has(b.packageName)) - Number(picked.has(a.packageName)) || a.label.localeCompare(b.label, locale, { sensitivity: 'base' }),
  );
}

function AppIcon({ uri }: { uri: string | null }) {
  const { colors } = useTheme();
  if (uri === null) return <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.surfaceAlt }} />;
  return <Image source={{ uri }} style={{ width: 36, height: 36 }} accessibilityIgnoresInvertColors />;
}

export default function PhoneBuzzAppsScreen() {
  const { t, language } = useT();
  const { userData, reviseUserData } = useAppData();
  const prefs = userData.phoneBuzz;
  const [chosenAtOpen] = useState(prefs.apps);
  const [installed, setInstalled] = useState<readonly InstalledApp[] | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let open = true;
    const show = (apps: readonly InstalledApp[]): void => {
      if (open) setInstalled(apps);
    };
    phoneBuzzNative.apps().then(show, () => show([]));
    return () => {
      open = false;
    };
  }, []);

  const wanted = query.trim().toLocaleLowerCase(language);
  const shown = installed === null ? [] : pickable(installed, chosenAtOpen, language).filter((app) => app.label.toLocaleLowerCase(language).includes(wanted));
  const full = prefs.apps.length >= MAX_BUZZ_APPS;

  const choose = (name: string, on: boolean): void => {
    void reviseUserData(({ phoneBuzz }) => {
      const others = phoneBuzz.apps.filter((app) => app !== name);
      return { phoneBuzz: { ...phoneBuzz, apps: on ? [...others, name] : others } };
    });
  };

  return (
    <SettingsPage title={t('buzz.picker.title')} testID="phone-buzz-apps-screen">
      <SearchField value={query} onChangeText={setQuery} label={t('buzz.picker.search')} testID="buzz-app-search" />
      <AppText variant="label" muted>
        {t('buzz.picker.privacy')}
      </AppText>
      {full ? (
        <AppText variant="label" accessibilityLiveRegion="polite" testID="buzz-apps-full">
          {t('buzz.picker.full', { count: MAX_BUZZ_APPS })}
        </AppText>
      ) : null}
      {installed === null ? (
        <AppText variant="body" muted>
          {t('buzz.picker.loading')}
        </AppText>
      ) : shown.length === 0 ? (
        <AppText variant="body" muted testID="buzz-apps-none">
          {t('buzz.picker.none')}
        </AppText>
      ) : (
        <ListGroup>
          {shown.map((app) => {
            const on = prefs.apps.includes(app.packageName);
            return (
              <ListRow
                key={app.packageName}
                title={app.label}
                subtitle={app.icon === null ? t('buzz.picker.gone') : undefined}
                leading={<AppIcon uri={app.icon} />}
                right={
                  <Toggle
                    label={t('buzz.picker.a11y', { app: app.label })}
                    value={on}
                    disabled={!on && full}
                    onChange={(next) => choose(app.packageName, next)}
                    testID={`toggle-${app.packageName}`}
                  />
                }
                testID={`buzz-app-${app.packageName}`}
              />
            );
          })}
        </ListGroup>
      )}
    </SettingsPage>
  );
}
