import { View } from 'react-native';

import type { PaceOfAging, PhenoPoint } from '@/data/bodyAgeDerived';
import { trailChanges, TRAIL_STEADY_YEARS, type TrailView } from '@/data/trailDerived';
import { useT } from '@/i18n/useT';
import { formatNumber, formatSigned } from '@/lib/format';
import { openTab } from '@/lib/openTab';
import { StatRow, StatTile } from '@/ui/activity/parts';
import { AppText } from '@/ui/AppText';
import { Chip } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import { TRAIL_RULES, bloodChange, bloodChecks, bloodResult, habitName, longYounger, moverChip, moverCounted, type TrailText } from '@/ui/health/trailText';
import { Icon } from '@/ui/Icon';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { Sheet } from '@/ui/Sheet';
import { spacing, useTheme } from '@/ui/theme';

export type TrailSheetKind = 'trail' | 'blood';

const DIRECTIONS = ['younger', 'steady', 'older'] as const;

function Rule({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md, gap: spacing.xs }}>
      <AppText variant="label" muted>
        {text}
      </AppText>
    </View>
  );
}

function TrailBody({ view, text }: { view: TrailView; text: TrailText }) {
  const { t, language } = text;
  const { colors } = useTheme();
  const steady = formatNumber(TRAIL_STEADY_YEARS, 1, language);
  const thenWeek = view.state === 'ready' ? view.weeks.find((w) => w.day === view.then.day) : undefined;
  const nowWeek = view.state === 'ready' ? view.weeks.find((w) => w.day === view.now.day) : undefined;
  const habits = thenWeek === undefined || nowWeek === undefined ? [] : trailChanges(thenWeek, nowWeek);
  return (
    <>
      <AppText variant="body" soft>
        {t('health.bodyAge.trail.sheet.how', { window: TRAIL_RULES.windowWeeks })}
      </AppText>
      <AppText variant="body" soft>
        {t('health.bodyAge.trail.sheet.direction', { weeks: TRAIL_RULES.weeks, min: TRAIL_RULES.min })}
      </AppText>
      <View>
        {DIRECTIONS.map((direction, i) => (
          <View key={direction} style={{ flexDirection: 'row', gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: i < DIRECTIONS.length - 1 ? 1 : 0, borderBottomColor: colors.border }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 8, backgroundColor: colors.positive }} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="body" style={{ fontWeight: '500' }}>
                {t(`health.bodyAge.trail.direction.${direction}`)}
              </AppText>
              <AppText variant="label" muted>
                {t(`health.bodyAge.trail.sheet.${direction}`, { steady })}
              </AppText>
            </View>
          </View>
        ))}
      </View>
      {view.state === 'ready' && habits.length > 0 ? (
        <View style={{ gap: spacing.sm }} testID="trail-sheet-habits">
          <AppText variant="caption" muted style={{ fontWeight: '600' }}>
            {t('health.bodyAge.trail.sheet.habits', { weeks: view.spanWeeks })}
          </AppText>
          <ListGroup>
            {habits.map((m) => (
              <ListRow key={m.id} testID={`trail-sheet-habit-${m.id}`} title={habitName(m.id, t)} subtitle={moverCounted(m, text)} right={<Chip label={moverChip(m, text)} />} />
            ))}
          </ListGroup>
          <AppText variant="label" muted testID="trail-sheet-together">
            {t('health.bodyAge.trail.sheet.together', { then: longYounger(view.then.younger, text), now: longYounger(view.now.younger, text) })}
          </AppText>
        </View>
      ) : null}
      <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md, gap: spacing.xs }}>
        <AppText variant="bodyStrong">{t('health.bodyAge.trail.sheet.whenTitle')}</AppText>
        <AppText variant="label" muted>
          {t('health.bodyAge.trail.sheet.when', { worn: TRAIL_RULES.worn, window: TRAIL_RULES.window, min: TRAIL_RULES.min, weeks: TRAIL_RULES.weeks, paused: TRAIL_RULES.paused })}
        </AppText>
      </View>
      <Rule text={t('health.bodyAge.trail.sheet.limits')} />
    </>
  );
}

function BloodBody({ pace, history, text, onClose }: { pace: PaceOfAging; history: readonly PhenoPoint[]; text: TrailText; onClose: () => void }) {
  const { t, language } = text;
  const { colors } = useTheme();
  const go = (href: '/health/labs' | '/health/labs-upload' | '/you/edit'): void => {
    onClose();
    openTab(href);
  };
  if (pace.ok) {
    const change = bloodChange(pace);
    return (
      <>
        <StatRow>
          <StatTile label={t('health.bodyAge.blood.tile.age')} value={formatSigned(change.change, 1, language)} unit={t('health.bodyAge.years')} unitBelow testID="blood-sheet-age" />
          <StatTile label={t('health.bodyAge.blood.tile.calendar')} value={formatSigned(change.passed, 1, language)} unit={t('health.bodyAge.years')} unitBelow testID="blood-sheet-calendar" />
        </StatRow>
        <AppText variant="body" soft testID="blood-sheet-result">
          {bloodResult(change, text)}
        </AppText>
        <AppText variant="label" muted>
          {t('health.bodyAge.blood.caveat')}
        </AppText>
        <Button label={t('health.bodyAge.blood.panels')} variant="secondary" onPress={() => go('/health/labs')} testID="blood-sheet-panels" />
        <Rule text={t('health.bodyAge.blood.source')} />
      </>
    );
  }
  const checks = bloodChecks(pace, history, text);
  return (
    <>
      <AppText variant="body" soft>
        {t('health.bodyAge.blood.intro')}
      </AppText>
      <ListGroup>
        {checks.map((check) => (
          <ListRow
            key={check.key}
            testID={`blood-sheet-${check.key}`}
            leading={
              <View accessible accessibilityLabel={t(check.state === 'done' ? 'health.bodyAge.blood.check.done' : 'health.bodyAge.blood.check.missing')} testID={`blood-sheet-${check.key}-${check.state}`}>
                <Icon name={check.state === 'done' ? 'checkCircle' : 'circle'} size={24} color={check.state === 'done' ? colors.positive : colors.textFaint} strokeWidth={2} />
              </View>
            }
            title={check.title}
            subtitle={check.note}
          />
        ))}
      </ListGroup>
      {pace.reason === 'needs-birth-date' ? <Button label={t('health.vo2max.editProfile')} variant="secondary" onPress={() => go('/you/edit')} testID="blood-sheet-profile" /> : null}
      <Button label={t('health.labs.add')} icon="plus" variant="secondary" onPress={() => go('/health/labs-upload')} testID="blood-sheet-add" />
      <Rule text={t('health.bodyAge.blood.source')} />
    </>
  );
}

interface Props {
  open: TrailSheetKind | null;
  onClose: () => void;
  view: TrailView;
  pace: PaceOfAging;
  history: readonly PhenoPoint[];
}

export function TrailSheets({ open, onClose, view, pace, history }: Props) {
  const { t, language } = useT();
  const text: TrailText = { t, language };
  if (open === null) return null;
  if (open === 'trail') {
    return (
      <Sheet visible onClose={onClose} title={t('health.bodyAge.trail.title')} subtitle={t('health.bodyAge.trail.sheet.lede')} testID="trail-sheet">
        <TrailBody view={view} text={text} />
      </Sheet>
    );
  }
  return (
    <Sheet visible onClose={onClose} title={t('health.bodyAge.blood.title')} subtitle={t('health.bodyAge.blood.lede')} testID="blood-sheet">
      <BloodBody pace={pace} history={history} text={text} onClose={onClose} />
    </Sheet>
  );
}
