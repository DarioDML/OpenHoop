import { useState, type ReactElement } from 'react';
import { TextInput, View } from 'react-native';

import { useAppData } from '@/data/context';
import { CATALOGUE, METRIC_CATEGORIES, catalogueLabel, type CatalogueExtra, type CatalogueItem, type MetricCategory, type MetricReading } from '@/data/healthDerived';
import type { TranslationKey } from '@/i18n';
import { useT, type TFunction } from '@/i18n/useT';
import { formatDuration, formatNumber } from '@/lib/format';
import { formatTemperature, formatTemperatureDelta, formatWeight, useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Pill } from '@/ui/Chip';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { HealthPage } from '@/ui/health/HealthPage';
import { Icon } from '@/ui/Icon';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { ParityBadge } from '@/ui/ParityBadge';
import { fonts, radius, spacing, useTheme } from '@/ui/theme';
import { IconButton } from '@/ui/TopBar';
import type { Language, Units } from '@/data/types';
import { useWeightKg } from '@/data/useWeight';

const CATEGORY_LABEL: Record<MetricCategory, TranslationKey> = {
  readiness: 'health.metrics.cat.readiness',
  sleep: 'health.metrics.cat.sleep',
  load: 'health.metrics.cat.load',
  health: 'health.metrics.cat.health',
  raw: 'health.metrics.cat.raw',
};

const CHIP_LABEL: Record<MetricCategory, TranslationKey> = {
  readiness: 'health.metrics.chip.readiness',
  sleep: 'health.metrics.chip.sleep',
  load: 'health.metrics.chip.load',
  health: 'health.metrics.chip.health',
  raw: 'health.metrics.chip.raw',
};

function withNote(text: string, noteKey: TranslationKey | undefined, t: TFunction): string {
  return noteKey === undefined ? text : `${text} · ${t(noteKey)}`;
}

function readingText(reading: MetricReading, t: TFunction, language: Language, units: Units): string {
  if (reading.kind === 'none') return reading.reasonKey === undefined ? t('health.metrics.noData') : t(reading.reasonKey);
  if (reading.kind === 'duration') return formatDuration(t, reading.seconds);
  if (reading.kind === 'weight') {
    const shown = formatWeight(reading.kg, units, language);
    return `${shown.value} ${shown.unit}`;
  }
  if (reading.kind === 'temperature') {
    const shown = reading.delta ? formatTemperatureDelta(reading.celsius, units, language) : formatTemperature(reading.celsius, units, language);
    return `${shown.value} ${shown.unit}`;
  }
  if (reading.kind === 'text') return withNote(t(reading.key, reading.params), reading.noteKey, t);
  const number = formatNumber(reading.value, reading.decimals, language);
  return withNote(reading.unitKey ? `${number} ${t(reading.unitKey)}` : number, reading.noteKey, t);
}

function matches(item: CatalogueItem, query: string, t: TFunction): boolean {
  return query === '' || catalogueLabel(item, t).toLowerCase().includes(query) || t(CATEGORY_LABEL[item.category]).toLowerCase().includes(query);
}

export default function MetricsScreen() {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { days, userData, profile, labResults, observedMaxHr } = useAppData();
  const explain = useExplain();
  const units = useUnits();
  const weightKg = useWeightKg();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<MetricCategory | null>(null);
  const normalized = query.trim().toLowerCase();
  const extra: CatalogueExtra = { sex: userData.sex, labResults, observedMaxHr: observedMaxHr?.bpm ?? null };
  const visible = CATALOGUE.filter((item) => matches(item, normalized, t) && (category === null || item.category === category));

  const row = (item: CatalogueItem): ReactElement => {
    const reading = item.read(days, weightKg, profile, extra);
    const term = item.term;
    const text = readingText(reading, t, language, units);
    const right = (
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {item.level ? <ParityBadge level={item.level} /> : null}
        {term === null ? null : (
          <IconButton
            icon="info"
            label={t('explain.whatIs', { name: catalogueLabel(item, t) })}
            onPress={() => explain.about({ term, index: days.length - 1, shown: { value: reading.kind === 'none' ? null : text, unit: null, reason: null } })}
            testID={`metric-${item.id}-about`}
          />
        )}
      </View>
    );
    return <ListRow key={item.id} testID={`metric-${item.id}`} title={catalogueLabel(item, t)} subtitle={text} right={right} href={item.href} />;
  };

  return (
    <HealthPage
      title={t('health.metrics.title')}
      testID="health-metrics"
      hero={
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            minHeight: 52,
            paddingHorizontal: spacing.lg,
            borderRadius: radius.pill,
            borderWidth: 1,
            borderColor: colors.borderStrong,
            backgroundColor: colors.surface,
          }}>
          <Icon name="search" color={colors.textMuted} size={20} />
          <TextInput
            testID="metrics-search"
            accessibilityLabel={t('health.metrics.search')}
            placeholder={t('health.metrics.searchHint')}
            placeholderTextColor={colors.textFaint}
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            style={{ flex: 1, minHeight: 48, color: colors.text, fontSize: 16, fontFamily: fonts.regular }}
          />
        </View>
      }>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }} testID="metrics-chips">
        {METRIC_CATEGORIES.map((id) => (
          <Pill key={id} label={t(CHIP_LABEL[id])} selected={category === id} onPress={() => setCategory((current) => (current === id ? null : id))} testID={`metrics-chip-${id}`} />
        ))}
      </View>
      {visible.length === 0 ? (
        <AppText variant="body" muted testID="metrics-none">
          {t('health.metrics.noMatch')}
        </AppText>
      ) : null}
      {category !== null ? (
        visible.length > 0 ? (
          <ListGroup>{visible.map(row)}</ListGroup>
        ) : null
      ) : (
        METRIC_CATEGORIES.map((cat) => {
          const items = visible.filter((item) => item.category === cat);
          if (items.length === 0) return null;
          return (
            <ListGroup key={cat} title={t(CATEGORY_LABEL[cat])}>
              {items.map(row)}
            </ListGroup>
          );
        })
      )}
    </HealthPage>
  );
}
