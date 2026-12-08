import { useState } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { STEALTH_METRICS, hiddenMetrics, withMetricHidden, withStealthEnabled, type StealthMetric, type StealthMode } from '@/data/stealth';
import { termName, type TermId } from '@/data/termNames';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { isIos } from '@/lib/platform';
import { stealthNative, type TileResult } from '@/lib/stealthNative';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button, Toggle } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { Screen } from '@/ui/Screen';
import { spacing, useTheme } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

const TERM: Readonly<Record<StealthMetric, TermId>> = { readiness: 'readiness', load: 'load', sleepScore: 'sleepScore', stress: 'stress' };
const SUB: Readonly<Partial<Record<StealthMetric, TranslationKey>>> = { load: 'stealth.metric.load.sub', sleepScore: 'stealth.metric.sleepScore.sub' };
const TILE_NOTE: Readonly<Partial<Record<TileResult, TranslationKey>>> = {
  added: 'stealth.tile.added',
  alreadyAdded: 'stealth.tile.already',
  failed: 'stealth.tile.manual',
  unsupported: 'stealth.tile.manual',
};

function statusKey(mode: StealthMode): { key: TranslationKey; count: number } {
  const count = hiddenMetrics(mode).length;
  if (!mode.enabled) return { key: 'stealth.status.off', count };
  if (count === 0) return { key: 'stealth.status.onNone', count };
  return { key: count === 1 ? 'stealth.status.onOne' : 'stealth.status.on', count };
}

function TilePreview({ on }: { on: boolean }) {
  const { t } = useT();
  const { colors } = useTheme();
  const fill = on ? colors.accent : colors.surfaceAlt;
  const ink = on ? colors.primaryOn : colors.text;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ minHeight: 64, borderRadius: 20, backgroundColor: fill, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, alignSelf: 'flex-start' }}
      testID="stealth-tile-preview">
      <Icon name="eyeOff" size={22} color={ink} />
      <View>
        <AppText variant="bodyStrong" color={ink} maxFontSizeMultiplier={1.3}>
          {t('stealth.tile.name')}
        </AppText>
        <AppText variant="label" color={ink} maxFontSizeMultiplier={1.3}>
          {t(on ? 'stealth.native.on' : 'stealth.native.off')}
        </AppText>
      </View>
    </View>
  );
}

export default function StealthSettingsScreen() {
  const { t } = useT();
  const { colors } = useTheme();
  const { userData, updateUserData } = useAppData();
  const mode = userData.stealthMode;
  const ios = isIos();
  const [tileNote, setTileNote] = useState<TranslationKey | null>(null);
  const [adding, setAdding] = useState(false);
  const canAddTile = !ios && stealthNative.canAddTile();
  const status = statusKey(mode);

  const save = (next: StealthMode): void => {
    void updateUserData({ stealthMode: next });
  };

  const addTile = async (): Promise<void> => {
    setAdding(true);
    const result = await stealthNative.addTile();
    setAdding(false);
    setTileNote(TILE_NOTE[result] ?? null);
  };

  return (
    <Screen header={<TopBar title={t('set.stealthMode')} />} tint="neutral" testID="stealth-settings">
      <Card style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="eyeOff" size={24} color={colors.accent} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="cardTitle">{t('set.stealthMode')}</AppText>
            <AppText variant="label" color={mode.enabled ? colors.accent : colors.textMuted} testID="stealth-status">
              {t(status.key, { count: status.count })}
            </AppText>
          </View>
          <Toggle label={t('set.stealthMode')} value={mode.enabled} onChange={(on) => save(withStealthEnabled(mode, on, Date.now()))} testID="stealth-enabled" />
        </View>
        <AppText variant="body" soft>
          {t('stealth.body')}
        </AppText>
      </Card>

      <View style={{ gap: spacing.sm }}>
        <AppText variant="bodyStrong" muted style={{ marginTop: spacing.sm }}>
          {t('stealth.hideThese')}
        </AppText>
        <ListGroup>
          {STEALTH_METRICS.map((metric) => {
            const label = termName(TERM[metric], t);
            const sub = SUB[metric];
            return (
              <ListRow
                key={metric}
                title={label}
                subtitle={sub === undefined ? undefined : t(sub)}
                right={
                  <Toggle
                    label={t('stealth.metric.a11y', { label })}
                    value={mode.hidden.includes(metric)}
                    onChange={(hidden) => save(withMetricHidden(mode, metric, hidden, Date.now()))}
                    testID={`stealth-metric-${metric}`}
                  />
                }
                testID={`stealth-row-${metric}`}
              />
            );
          })}
        </ListGroup>
      </View>

      <Card style={{ gap: spacing.md }} testID="stealth-one-tap">
        <AppText variant="cardTitle">{t('stealth.oneTap')}</AppText>
        {ios ? null : (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md }}>
              <TilePreview on={mode.enabled} />
              <AppText variant="body" soft style={{ flex: 1, minWidth: 160 }}>
                {t('stealth.tile.body')}
              </AppText>
            </View>
            {canAddTile ? (
              <Button label={t('stealth.tile.add')} variant="soft" icon="plus" disabled={adding} onPress={() => void addTile()} testID="stealth-add-tile" />
            ) : (
              <AppText variant="label" muted testID="stealth-tile-manual">
                {t('stealth.tile.manual')}
              </AppText>
            )}
            {tileNote === null || !canAddTile ? null : (
              <AppText variant="label" muted accessibilityLiveRegion="polite" testID="stealth-tile-note">
                {t(tileNote)}
              </AppText>
            )}
          </>
        )}
        <AppText variant={ios ? 'body' : 'label'} muted={!ios} soft={ios} testID="stealth-shortcut-hint">
          {t(ios ? 'stealth.shortcut.ios' : 'stealth.shortcut.android')}
        </AppText>
      </Card>

      <Card style={{ gap: spacing.sm }}>
        <AppText variant="cardTitle">{t('stealth.where.title')}</AppText>
        <AppText variant="body" soft>
          {t('stealth.where.body')}
        </AppText>
      </Card>
    </Screen>
  );
}
