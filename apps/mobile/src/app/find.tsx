import { useLocalSearchParams, type Href } from 'expo-router';
import { useMemo, useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { singleParam } from '@/data/dailyDerived';
import { CATALOGUE, METRIC_CATEGORIES, catalogueLabel, type CatalogueExtra, type CatalogueItem, type MetricCategory, type MetricReading } from '@/data/healthDerived';
import { buildSearchIndex, entryHref, search, type SearchEntry } from '@/data/searchIndex';
import type { Language, Units } from '@/data/types';
import { useViewRange } from '@/data/ViewRangeProvider';
import { useWeightKg } from '@/data/useWeight';
import type { TranslationKey } from '@/i18n';
import { useT, type TFunction } from '@/i18n/useT';
import { formatDuration, formatNumber } from '@/lib/format';
import { formatTemperature, formatTemperatureDelta, formatWeight, useUnits } from '@/lib/units';
import { AppHeader } from '@/ui/AppHeader';
import { AppText } from '@/ui/AppText';
import { Pill } from '@/ui/Chip';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { ParityBadge } from '@/ui/ParityBadge';
import { Screen } from '@/ui/Screen';
import { SearchField } from '@/ui/SearchField';
import { spacing } from '@/ui/theme';
import { IconButton } from '@/ui/TopBar';

const MAX_QUERY = 80;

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

const CATALOGUE_BY_ID: ReadonlyMap<string, CatalogueItem> = new Map(CATALOGUE.map((item) => [item.id, item]));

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

function Group({ id, title, children }: { id: string; title?: string; children: ReactElement[] }) {
  return (
    <View testID={`find-group-${id}`}>
      <ListGroup title={title}>{children}</ListGroup>
    </View>
  );
}

export default function FindScreen() {
  const { t, language } = useT();
  const { days, userData, profile, labResults, observedMaxHr } = useAppData();
  const explain = useExplain();
  const units = useUnits();
  const weightKg = useWeightKg();
  const { day, isLatest } = useViewRange();
  const params = useLocalSearchParams<{ q?: string | string[] }>();
  const [query, setQuery] = useState((singleParam(params.q) ?? '').slice(0, MAX_QUERY));
  const [category, setCategory] = useState<MetricCategory | null>(null);
  const index = useMemo(() => buildSearchIndex({ t, language }), [t, language]);
  const trimmed = query.trim();
  const results = useMemo(() => search(index, trimmed), [index, trimmed]);
  const viewedDay = isLatest ? null : day;
  const extra: CatalogueExtra = { sex: userData.sex, labResults, observedMaxHr: observedMaxHr?.bpm ?? null };

  const about = (term: NonNullable<SearchEntry['term']>, label: string, value: string | null, testID: string): ReactElement => (
    <IconButton
      icon="info"
      label={t('explain.whatIs', { name: label })}
      onPress={() => explain.about({ term, index: days.length - 1, shown: { value, unit: null, reason: null } })}
      testID={testID}
    />
  );

  const catalogueRow = (item: CatalogueItem, href: Href): ReactElement => {
    const reading = item.read(days, weightKg, profile, extra);
    const label = catalogueLabel(item, t);
    const text = readingText(reading, t, language, units);
    const right = (
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {item.level ? <ParityBadge level={item.level} /> : null}
        {item.term === null ? null : about(item.term, label, reading.kind === 'none' ? null : text, `metric-${item.id}-about`)}
      </View>
    );
    return <ListRow key={item.id} testID={`metric-${item.id}`} title={label} subtitle={text} right={right} href={href} />;
  };

  const row = (entry: SearchEntry): ReactElement => {
    const href = entryHref(entry, viewedDay);
    const item = entry.catalogueId === undefined ? undefined : CATALOGUE_BY_ID.get(entry.catalogueId);
    if (item !== undefined) return catalogueRow(item, href);
    const right = entry.kind === 'metric' && entry.term !== undefined ? about(entry.term, entry.label, null, `find-${entry.id}-about`) : undefined;
    return <ListRow key={entry.id} testID={`find-${entry.id}`} title={entry.label} subtitle={entry.sub} right={right} href={href} />;
  };

  const browse = (): ReactElement => {
    const listed = CATALOGUE.flatMap((item) => index.filter((entry) => entry.catalogueId === item.id));
    const visible = category === null ? listed : listed.filter((entry) => entry.category === category);
    return (
      <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }} testID="metrics-chips">
          {METRIC_CATEGORIES.map((id) => (
            <Pill key={id} label={t(CHIP_LABEL[id])} selected={category === id} onPress={() => setCategory((current) => (current === id ? null : id))} testID={`metrics-chip-${id}`} />
          ))}
        </View>
        {category !== null ? (
          <Group id="browse">{visible.map(row)}</Group>
        ) : (
          METRIC_CATEGORIES.map((cat) => {
            const entries = visible.filter((entry) => entry.category === cat);
            if (entries.length === 0) return null;
            return (
              <Group key={cat} id={`browse-${cat}`} title={t(CATEGORY_LABEL[cat])}>
                {entries.map(row)}
              </Group>
            );
          })
        )}
        <Group id="more" title={t('find.more')}>
          {[
            <ListRow key="settings" testID="find-all-settings" title={t('find.allSettings')} subtitle={t('find.allSettings.sub')} href="/you" />,
            <ListRow key="terms" testID="find-all-terms" title={t('terms.title')} subtitle={t('find.allTerms.sub')} href="/settings/terms" />,
          ]}
        </Group>
      </>
    );
  };

  const found = (): ReactElement => {
    const metrics = results.filter((entry) => entry.kind === 'metric' || entry.kind === 'page');
    const settings = results.filter((entry) => entry.kind === 'setting');
    const terms = results.filter((entry) => entry.kind === 'term');
    return (
      <>
        {results.length === 0 ? (
          <AppText variant="body" muted testID="find-no-match">
            {t('find.noMatch', { query: trimmed })}
          </AppText>
        ) : null}
        {metrics.length > 0 ? (
          <Group id="metrics" title={t('find.group.metrics')}>
            {metrics.map(row)}
          </Group>
        ) : null}
        {settings.length > 0 ? (
          <Group id="settings" title={t('find.group.settings')}>
            {settings.map(row)}
          </Group>
        ) : null}
        {terms.length > 0 ? (
          <Group id="terms" title={t('find.group.terms')}>
            {terms.map(row)}
          </Group>
        ) : null}
        <ListGroup>
          <ListRow
            title={t('set.searchTerms', { query: trimmed })}
            subtitle={t('set.searchTerms.sub')}
            href={{ pathname: '/settings/terms', params: { q: trimmed } }}
            testID="find-search-terms"
          />
        </ListGroup>
      </>
    );
  };

  return (
    <Screen header={<AppHeader title={t('find.title')} back />} tint="neutral" testID="find">
      <SearchField
        value={query}
        onChangeText={(text) => setQuery(text.slice(0, MAX_QUERY))}
        label={t('find.search')}
        placeholder={t('healthTab.find')}
        autoFocus={singleParam(params.q) === null}
        testID="find-search"
      />
      {trimmed === '' ? browse() : found()}
    </Screen>
  );
}
