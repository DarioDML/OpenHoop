import { router } from 'expo-router';
import { useMemo, useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { formatLongDay } from '@/data/dailyDerived';
import { standOutMethod, standOutView } from '@/data/standOutView';
import { useT } from '@/i18n/useT';
import { todayIso } from '@/lib/format';
import { useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Page, SectionTitle } from '@/ui/daily/bits';
import { ChevronButton } from '@/ui/daily/HomeHeader';
import { useDayIndexOr } from '@/ui/daily/useDayParam';
import { Icon } from '@/ui/Icon';
import { ListRow } from '@/ui/ListGroup';
import { Sheet } from '@/ui/Sheet';
import { LikeRow, StandOutStrip, StoodOutRow } from '@/ui/standOut/StandOutParts';
import { radius, spacing, useTheme } from '@/ui/theme';

function KeyChips(): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 6, columnGap: spacing.lg }} testID="stood-out-key">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View style={{ width: 18, height: 12, borderRadius: 4, backgroundColor: colors.surface3, borderWidth: 1, borderColor: colors.borderStrong }} />
        <AppText variant="label" soft>
          {t('standOut.key.usual')}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View style={{ width: 12, height: 12, borderRadius: radius.pill, backgroundColor: colors.text }} />
        <AppText variant="label" soft>
          {t('standOut.key.stood')}
        </AppText>
      </View>
      <AppText variant="label" soft>
        {t('standOut.key.direction')}
      </AppText>
    </View>
  );
}

export default function StoodOutScreen(): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const units = useUnits();
  const { days, userData } = useAppData();
  const opened = useDayIndexOr(days, days.length - 1);
  const [picked, setPicked] = useState<string | null>(null);
  const [method, setMethod] = useState(false);
  const pickedIndex = picked === null ? -1 : days.findIndex((d) => d.day === picked);
  const index = pickedIndex >= 0 ? pickedIndex : opened;
  const day = days[index]?.day ?? null;
  const view = useMemo(
    () => standOutView({ days, index, journal: userData.journal, questions: userData.journalQuestions }, { t, language, units }),
    [days, index, userData.journal, userData.journalQuestions, t, language, units],
  );
  const stood = view.rows.filter((row) => row.standsOut);
  const like = view.rows.filter((row) => !row.standsOut);
  const dayLabel = day === null ? '' : day === todayIso(new Date()) ? t('home.todayDated', { day: formatLongDay(day, language) }) : formatLongDay(day, language);
  const step = (by: -1 | 1): void => {
    const next = days[index + by];
    if (next !== undefined) setPicked(next.day);
  };

  return (
    <Page
      title={t('standOut.title')}
      testID="stood-out"
      hero={
        <View style={{ gap: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
            <ChevronButton direction="prev" enabled={index > 0} label={t('standOut.earlier')} onPress={() => step(-1)} />
            <AppText variant="bodyStrong" testID="stood-out-day" style={{ flexShrink: 1, textAlign: 'center' }}>
              {dayLabel}
            </AppText>
            <ChevronButton direction="next" enabled={index < days.length - 1} label={t('standOut.later')} onPress={() => step(1)} />
          </View>
          <AppText variant="h2" accessibilityRole="header" testID="stood-out-headline">
            {view.headline}
          </AppText>
          {view.sub === null && view.body === null ? null : (
            <AppText variant="lead" soft testID="stood-out-sub">
              {[view.sub, view.body].filter((part): part is string => part !== null).join(' ')}
            </AppText>
          )}
          {view.caution === null ? null : (
            <AppText variant="label" soft testID="stood-out-caution">
              {view.caution}
            </AppText>
          )}
          {view.rows.length === 0 ? null : (
            <View style={{ gap: spacing.md, paddingTop: spacing.sm }}>
              <StandOutStrip view={view} size="large" ring={colors.background} testID="stood-out-strip" />
              <KeyChips />
            </View>
          )}
        </View>
      }>
      {stood.length === 0 ? null : (
        <View style={{ gap: spacing.md }}>
          <SectionTitle title={t('standOut.section.stood')} />
          <Card style={{ gap: 0, paddingVertical: 2 }} testID="stood-out-findings">
            {stood.map((row, i) => (
              <StoodOutRow key={row.key} row={row} divider={i < stood.length - 1} testID={`stood-out-row-${row.key}`} />
            ))}
          </Card>
          {view.more === null ? null : (
            <AppText variant="label" soft testID="stood-out-more">
              {view.more}
            </AppText>
          )}
          <AppText variant="label" muted>
            {view.legend.dots}
          </AppText>
        </View>
      )}
      {like.length === 0 ? null : (
        <View style={{ gap: spacing.md }}>
          <SectionTitle title={t('standOut.section.like')} />
          <AppText variant="label" muted>
            {view.legend.bar}
          </AppText>
          <Card style={{ gap: 0, paddingVertical: 2 }} testID="stood-out-like">
            {like.map((row, i) => (
              <LikeRow key={row.key} row={row} divider={i < like.length - 1} testID={`stood-out-like-${row.key}`} />
            ))}
          </Card>
        </View>
      )}
      {view.waiting === null ? null : (
        <View style={{ gap: spacing.md }} testID="stood-out-waiting">
          <SectionTitle title={view.waiting.title} />
          <AppText variant="label" muted>
            {view.waiting.body}
          </AppText>
          <Card style={{ gap: 0, paddingVertical: 2 }}>
            {view.waiting.values.map((value, i) => (
              <View key={value.key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: 56, borderBottomWidth: i < (view.waiting?.values.length ?? 0) - 1 ? 1 : 0, borderBottomColor: colors.border }}>
                <AppText variant="name">{value.name}</AppText>
                {value.soFar === null ? null : (
                  <AppText variant="label" soft numeric testID={`stood-out-waiting-${value.key}`}>
                    {value.soFar}
                  </AppText>
                )}
              </View>
            ))}
          </Card>
        </View>
      )}
      {view.notCompared.length === 0 ? null : (
        <View style={{ gap: spacing.md }} testID="stood-out-not-compared">
          <SectionTitle title={t('standOut.section.notCompared')} />
          <Card style={{ gap: 0, paddingVertical: 2 }}>
            {view.notCompared.map((item, i) => (
              <View key={item.key} style={{ minHeight: 56, justifyContent: 'center', gap: 2, paddingVertical: spacing.sm, borderBottomWidth: i < view.notCompared.length - 1 ? 1 : 0, borderBottomColor: colors.border }}>
                <AppText variant="name">{item.name}</AppText>
                <AppText variant="label" muted>
                  {item.reason}
                </AppText>
              </View>
            ))}
          </Card>
        </View>
      )}
      {view.note === null && view.logged.length === 0 ? null : (
        <View style={{ gap: spacing.md }}>
          {view.logged.length === 0 ? null : <SectionTitle title={t('standOut.section.logged')} />}
          <Card style={{ gap: 0, paddingVertical: 2 }} testID="stood-out-journal">
            {view.logged.map((entry) => (
              <View key={entry.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: 56, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <AppText variant="name" style={{ flexShrink: 1 }}>
                  {entry.name}
                </AppText>
                <AppText variant="label" soft>
                  {entry.value ?? t('standOut.notLogged')}
                </AppText>
              </View>
            ))}
            {view.note === null ? null : <ListRow testID="stood-out-note" icon={{ icon: 'journal', color: colors.purple, background: colors.purpleSoft }} title={view.note.title} subtitle={view.note.sub} href={view.note.href} />}
          </Card>
        </View>
      )}
      <Card style={{ gap: spacing.sm }} testID="stood-out-decided">
        <AppText variant="cardTitle" accessibilityRole="header">
          {t('standOut.section.decided')}
        </AppText>
        {view.decided.map((line) => (
          <AppText key={line} variant="body" soft>
            {line}
          </AppText>
        ))}
        <Pressable accessibilityRole="button" onPress={() => setMethod(true)} testID="stood-out-method" style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
          <AppText variant="link" color={colors.link}>
            {t('standOut.method')}
          </AppText>
          <Icon name="chevronRight" size={16} color={colors.link} />
        </Pressable>
      </Card>
      {view.history.length === 0 && view.quiet === null ? null : (
        <View style={{ gap: spacing.md }}>
          <SectionTitle title={t('standOut.section.history')} />
          {view.history.length === 0 ? null : (
            <Card style={{ gap: 0, paddingVertical: 2 }} testID="stood-out-history">
              {view.history.map((entry) => (
                <ListRow key={entry.day} testID={`stood-out-history-${entry.day}`} title={entry.label} subtitle={entry.summary} onPress={() => setPicked(entry.day)} />
              ))}
            </Card>
          )}
          {view.quiet === null ? null : (
            <AppText variant="label" muted testID="stood-out-quiet">
              {view.quiet}
            </AppText>
          )}
        </View>
      )}
      <Sheet visible={method} onClose={() => setMethod(false)} title={t('standOut.method')} testID="stood-out-method-sheet">
        {standOutMethod(t).map((line) => (
          <AppText key={line} variant="body" soft>
            {line}
          </AppText>
        ))}
        <Pressable accessibilityRole="link" onPress={() => { setMethod(false); router.push('/you/accuracy'); }} style={{ minHeight: 44, justifyContent: 'center' }} testID="stood-out-accuracy">
          <AppText variant="link">{t('made.accuracy')}</AppText>
        </Pressable>
      </Sheet>
    </Page>
  );
}
