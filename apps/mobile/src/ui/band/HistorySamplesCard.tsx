import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { latestMainNight, type HistorySamplesView } from '@/data/historySamples';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { formatClock, formatShortDay } from '@/lib/format';
import { formatTemperature } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import { SignalTrace } from '@/ui/dev/SignalTrace';
import { spacing, useTheme } from '@/ui/theme';

type Load = { state: 'loading' } | { state: 'ready'; view: HistorySamplesView | null };

function hasValues(values: readonly number[]): boolean {
  return values.some((value) => Number.isFinite(value));
}

function TraceBlock({ title, values, color, testID }: { title: string; values: readonly number[]; color: string; testID: string }) {
  const { t } = useT();
  return (
    <View style={{ gap: 6 }} testID={testID}>
      <AppText variant="label" style={{ fontWeight: '500' }}>
        {title}
      </AppText>
      {hasValues(values) ? (
        <SignalTrace series={[{ values, color }]} height={56} label={title} />
      ) : (
        <AppText variant="caption" muted>
          {t('bandPage.raw.noValues')}
        </AppText>
      )}
    </View>
  );
}

export function HistorySamplesCard() {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { historySamples, exportHistorySamples, days, settings } = useAppData();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [exporting, setExporting] = useState(false);
  const [failed, setFailed] = useState(false);
  const night = useMemo(() => latestMainNight(days), [days]);
  const onset = night?.from ?? null;
  const end = night?.to ?? null;

  useEffect(() => {
    let alive = true;
    setLoad({ state: 'loading' });
    void historySamples().then(
      (view) => {
        if (alive) setLoad({ state: 'ready', view });
      },
      () => {
        if (alive) setLoad({ state: 'ready', view: null });
      },
    );
    return () => {
      alive = false;
    };
  }, [historySamples, onset, end]);

  const share = async (): Promise<void> => {
    setExporting(true);
    setFailed(false);
    try {
      setFailed(!(await exportHistorySamples()));
    } finally {
      setExporting(false);
    }
  };

  if (load.state === 'loading') {
    return (
      <Card>
        <AppText variant="label" muted testID="history-loading">
          {t('bandPage.raw.historyLoading')}
        </AppText>
      </Card>
    );
  }
  const view = load.view;
  if (view === null || view.samples === 0) {
    return (
      <Card>
        <AppText variant="label" muted testID="history-empty">
          {t('bandPage.raw.historyEmpty')}
        </AppText>
      </Card>
    );
  }

  const tz = deviceTzOffsetS(new Date(view.from * 1000));
  const skinTitle = (key: TranslationKey): string => {
    if (view.skinRange === null) return t('bandPage.raw.skinPlain');
    const low = formatTemperature(view.skinRange.low, settings.units, language);
    const high = formatTemperature(view.skinRange.high, settings.units, language);
    return t(key, { low: low.value, high: high.value, unit: low.unit });
  };
  const rrTitle = view.rrRange === null ? t('bandPage.raw.rrPlain') : t('bandPage.raw.rr', { low: Math.round(view.rrRange.low), high: Math.round(view.rrRange.high) });

  return (
    <Card style={{ gap: spacing.md }} testID="history-samples">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}>
        <AppText variant="bodyStrong" style={{ flexShrink: 1 }}>
          {t('bandPage.raw.lastNight')}
        </AppText>
        <Chip label={t('bandPage.new')} tone="info" small />
      </View>
      <AppText variant="caption" muted>
        {t('bandPage.raw.lastNightBody', {
          date: formatShortDay(night?.day ?? unixToIsoDate(view.to, deviceTzOffsetS(new Date(view.to * 1000))), language),
          count: view.samples,
          from: formatClock(view.from, tz),
          to: formatClock(view.to, tz),
        })}
      </AppText>
      <TraceBlock title={t('bandPage.raw.movement')} values={view.motionG} color={colors.info} testID="history-movement" />
      <TraceBlock title={skinTitle('bandPage.raw.skin')} values={view.skinTempC} color={colors.warning} testID="history-skin" />
      <TraceBlock title={rrTitle} values={view.rrMs} color={colors.pink} testID="history-rr" />
      <Button label={exporting ? t('bandPage.raw.exporting') : t('bandPage.raw.export')} icon="export" variant="soft" disabled={exporting} onPress={() => void share()} testID="history-export" />
      {failed ? (
        <AppText variant="caption" color={colors.negative} testID="history-export-failed">
          {t('bandPage.raw.exportFailed')}
        </AppText>
      ) : null}
    </Card>
  );
}
