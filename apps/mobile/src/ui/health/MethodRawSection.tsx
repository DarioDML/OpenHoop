import type { Derived } from '@openhoop/core';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { calculationOptions, choiceForTerm } from '@/data/calculationChoice';
import { useAppData } from '@/data/context';
import { termName, type TermId } from '@/data/terms';
import type { ParityLevel } from '@/data/types';
import { isTranslationKey, type TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { StatRow } from '@/ui/daily/bits';
import type { ExplainTarget } from '@/ui/explain/ExplainProvider';
import { Icon } from '@/ui/Icon';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { tile } from '@/ui/manage/tiles';
import { ParityBadge } from '@/ui/ParityBadge';
import { radius, useTheme } from '@/ui/theme';

export type ExportResult = 'shared' | 'empty';

export interface MethodExport {
  title: string;
  subtitle: string;
  run: () => Promise<ExportResult>;
}

interface Props {
  term: TermId;
  derived: Derived | null;
  method: TranslationKey;
  level: ParityLevel;
  coverage: string;
  note?: string | null;
  beats?: { share: Derived | null; index: number };
  exportFile: MethodExport;
}

function calculationLine(term: TermId, derived: Derived | null, method: TranslationKey, algoChoices: Parameters<typeof calculationOptions>[1]): { name: TranslationKey | null; line: TranslationKey; metric: ReturnType<typeof choiceForTerm> } {
  const metric = choiceForTerm(term);
  if (metric !== null) {
    const active = calculationOptions(metric, algoChoices).find((option) => option.active);
    if (active !== undefined) return { name: active.name, line: active.line, metric };
  }
  const own = derived === null ? null : `calc.${derived.algo}.line`;
  return { name: null, line: own !== null && isTranslationKey(own) ? own : method, metric };
}

export function MethodRawSection({ term, derived, method, level, coverage, note = null, beats, exportFile }: Props) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { algoChoices } = useAppData();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<'idle' | 'empty' | 'failed'>('idle');
  const calc = calculationLine(term, derived, method, algoChoices);
  const share = beats?.share?.value ?? null;
  const percent = share === null ? null : formatNumber(Math.round(share * 100), 0, language);
  const beatsTarget: ExplainTarget | null =
    beats === undefined ? null : { term: 'beatQuality', index: beats.index, shown: { value: percent, unit: t('unit.percent'), reason: beats.share?.reason ?? null }, href: null };

  const runExport = async (): Promise<void> => {
    setBusy(true);
    setOutcome('idle');
    try {
      const result = await exportFile.run();
      setOutcome(result === 'empty' ? 'empty' : 'idle');
    } catch {
      setOutcome('failed');
    }
    setBusy(false);
  };

  return (
    <ListGroup title={t('vital.method.title')}>
      <View testID="method-calculation-block">
        <ListRow
          testID="method-calculation"
          icon={tile(colors, 'gear')}
          title={t('vital.method.calculation')}
          subtitle={calc.name === null || calc.name === 'calc.current.name' ? t(calc.line) : `${t(calc.name)} · ${t(calc.line)}`}
          chevron={false}
          right={
            calc.metric === null ? undefined : (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={t('vital.method.changeLabel')}
                onPress={() => router.push({ pathname: '/settings/calculation', params: { metric: calc.metric ?? '' } })}
                hitSlop={8}
                testID="method-change"
                style={{ minHeight: 44, justifyContent: 'center' }}>
                <AppText variant="label" color={colors.primary} style={{ fontWeight: '600' }}>
                  {t('vital.method.change')}
                </AppText>
              </Pressable>
            )
          }
        />
        {note === null ? null : (
          <AppText variant="caption" muted testID="method-calculation-note" style={{ paddingBottom: 8 }}>
            {note}
          </AppText>
        )}
      </View>
      <ListRow testID="method-coverage" icon={tile(colors, 'pulse')} title={t('vital.method.coverage')} subtitle={coverage} chevron={false} right={<ParityBadge level={level} />} />
      {beatsTarget !== null ? (
        <View testID="method-beats">
          <StatRow label={termName('beatQuality', t)} value={percent === null ? '' : t('metricDetail.beatsSetAsideValue', { percent })} explain={beatsTarget} testID="row-beats-set-aside" />
        </View>
      ) : null}
      <ListRow
        testID="method-export-row"
        icon={tile(colors, 'download')}
        title={exportFile.title}
        subtitle={outcome === 'failed' ? t('vital.export.failed') : outcome === 'empty' ? t('vital.export.empty') : exportFile.subtitle}
        chevron={false}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={exportFile.title}
            accessibilityState={{ busy, disabled: busy }}
            disabled={busy}
            onPress={() => void runExport()}
            testID="method-export"
            style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
            {busy ? <ActivityIndicator color={colors.text} /> : <Icon name="download" size={18} color={colors.text} />}
          </Pressable>
        }
      />
    </ListGroup>
  );
}
