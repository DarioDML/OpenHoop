import { setStringAsync } from 'expo-clipboard';
import Constants from 'expo-constants';
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState, type ReactElement } from 'react';
import { Linking, Platform, Pressable, Share, TextInput, View } from 'react-native';

import { useAppData } from '@/data/context';
import { formatLongDay, isDayString, singleParam } from '@/data/dailyDerived';
import { termHref } from '@/data/searchIndex';
import { isTermId, termName } from '@/data/terms';
import { ALL_PARTS, REPORT_TEXT_MAX, REPORT_TOPIC_LABEL, REPORT_TOPICS, reportDraft, reportFacts, reportNumber, reportPartViews, reportText, type ReportPart, type ReportParts, type ReportTopic } from '@/data/problemReport';
import { copyText } from '@/i18n/copy';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button, Toggle } from '@/ui/controls';
import { Page, SectionTitle } from '@/ui/daily/bits';
import { Icon } from '@/ui/Icon';
import { ListRow } from '@/ui/ListGroup';
import { Sheet } from '@/ui/Sheet';
import { fonts, radius, spacing, typeScale, useTheme } from '@/ui/theme';
import { useButtonAction } from '@/ui/useButtonAction';

function coverageOf(raw: string | null): number | null {
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** Report a problem: the user picks what it is about, says what happened, chooses what goes with it, and reads the exact text before anything leaves the phone. */
export default function ReportScreen(): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { device } = useAppData();
  const params = useLocalSearchParams<{ term?: string | string[]; day?: string | string[]; calc?: string | string[]; coverage?: string | string[] }>();
  const rawTerm = singleParam(params.term);
  const rawDay = singleParam(params.day);
  const term = rawTerm !== null && isTermId(rawTerm) ? rawTerm : null;
  const day = rawDay !== null && isDayString(rawDay) ? rawDay : null;
  const href = term === null ? null : termHref(term, day);
  const number = term === null || day === null ? null : reportNumber(termName(term, t), day, singleParam(params.calc) ?? '', coverageOf(singleParam(params.coverage)));
  const [topic, setTopic] = useState<ReportTopic>(number === null ? 'other' : 'number');
  const [what, setWhat] = useState('');
  const [parts, setParts] = useState<ReportParts>(ALL_PARTS);
  const [reading, setReading] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);
  const facts = useMemo(
    () =>
      reportFacts({
        appVersion: Constants.expoConfig?.version,
        os: Platform.OS,
        platformVersion: Platform.Version,
        device: { model: device.model, firmware: device.firmware },
        lastSync: device.lastSyncAt === null ? null : { atS: device.lastSyncAt, stopped: null },
      }),
    [device.model, device.firmware, device.lastSyncAt],
  );
  const input = { topic, what, parts, facts, number };
  const draft = reportDraft(input);
  const text = reportText(draft, t);
  const copy = useButtonAction(() => setStringAsync(text).catch(() => false));
  const views = reportPartViews({ topic, facts, number }, t);
  const toggle = (part: ReportPart, on: boolean): void => setParts((current) => ({ ...current, [part]: on }));

  const openPage = async (): Promise<void> => {
    try {
      await Linking.openURL(draft.url);
      setReading(false);
    } catch {
      setOpenFailed(true);
    }
  };

  return (
    <Page
      title={t('report.title')}
      testID="report"
      hero={
        <View style={{ gap: spacing.md }}>
          <AppText variant="title" accessibilityRole="header">
            {t('report.about')}
          </AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }} accessibilityRole="radiogroup">
            {REPORT_TOPICS.map((option) => {
              const selected = option === topic;
              return (
                <Pressable
                  key={option}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setTopic(option)}
                  testID={`report-topic-${option}`}
                  style={{ flexGrow: 1, flexBasis: 140, minHeight: 52, borderRadius: radius.md, borderWidth: 2, borderColor: selected ? colors.text : colors.borderStrong, backgroundColor: selected ? colors.surfaceAlt : 'transparent', paddingVertical: spacing.sm, paddingHorizontal: spacing.md, justifyContent: 'center' }}>
                  <AppText variant="name">{t(REPORT_TOPIC_LABEL[option])}</AppText>
                </Pressable>
              );
            })}
          </View>
        </View>
      }>
      {number === null || topic !== 'number' ? null : (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          <ListRow
            testID="report-number"
            icon={{ icon: 'pulse', color: colors.positive, background: colors.positiveSoft }}
            title={t('report.fromDay', { name: number.metric, day: formatLongDay(number.day, language) })}
            subtitle={t('report.from')}
            href={href ?? undefined}
            chevron={href !== null}
          />
        </Card>
      )}
      <View style={{ gap: 6 }}>
        <AppText variant="name" nativeID="report-what-label">
          {t('report.what')}
        </AppText>
        <TextInput
          accessibilityLabel={t('report.what')}
          accessibilityLabelledBy="report-what-label"
          value={what}
          onChangeText={(next) => setWhat(next.slice(0, REPORT_TEXT_MAX))}
          multiline
          maxLength={REPORT_TEXT_MAX}
          placeholderTextColor={colors.textFaint}
          testID="report-what"
          style={{ minHeight: 112, borderWidth: 1, borderColor: colors.textMuted, borderRadius: 12, backgroundColor: colors.surfaceAlt, color: colors.text, ...typeScale.lead, fontFamily: fonts.regular, paddingVertical: spacing.md, paddingHorizontal: 14, textAlignVertical: 'top' }}
        />
        <AppText variant="caption" muted testID="report-count">
          {t('report.count', { count: what.length, max: REPORT_TEXT_MAX })}
        </AppText>
      </View>
      <SectionTitle title={t('report.goes')} />
      <Card style={{ gap: 0, paddingVertical: 4 }} testID="report-parts">
        {views.map((view, i) => (
          <View key={view.part} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingVertical: 10, borderBottomWidth: i < views.length - 1 ? 1 : 0, borderBottomColor: colors.border }}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <AppText variant="name">{view.title}</AppText>
              <AppText variant="label" muted>
                {view.sub}
              </AppText>
            </View>
            <Toggle value={parts[view.part]} onChange={(on) => toggle(view.part, on)} label={view.title} testID={`report-part-${view.part}`} />
          </View>
        ))}
      </Card>
      <Card style={{ gap: 0, paddingVertical: 4 }}>
        <ListRow testID="report-read" icon={{ icon: 'eye', color: colors.textSoft, background: colors.surfaceAlt }} title={t('report.read')} subtitle={t('report.readSub')} onPress={() => setReading(true)} />
      </Card>
      <Card tone="outline" style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' }} testID="report-notice">
        <Icon name="shield" size={20} color={colors.textSoft} />
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <AppText variant="name">{t('report.noticeTitle')}</AppText>
          <AppText variant="body" soft>
            {copyText(draft.notice, t)}
          </AppText>
        </View>
      </Card>
      <Button label={t('report.open')} icon="link" onPress={() => setReading(true)} testID="report-open" />
      <Button label={t('report.share')} icon="upload" variant="secondary" onPress={() => void Share.share({ message: text })} testID="help-report-share" />
      <Sheet visible={reading} onClose={() => setReading(false)} title={t('report.textTitle')} testID="report-text-sheet">
        <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: spacing.md }}>
          <AppText variant="mono" testID="report-text" selectable>
            {text === '' ? t('report.empty') : text}
          </AppText>
        </View>
        <AppText variant="label" soft>
          {copyText(draft.notice, t)}
        </AppText>
        {openFailed ? (
          <AppText variant="label" color={colors.negative} testID="report-open-failed">
            {t('report.openFailed')}
          </AppText>
        ) : null}
        <Button label={t('report.openNow')} icon="link" onPress={() => void openPage()} testID="report-open-now" />
        <Button label={t('report.copy')} icon="clipboard" variant="secondary" onPress={() => void copy.run()} disabled={text === ''} busy={copy.busy} done={copy.done} doneLabel={t('report.copied')} testID="report-copy" />
        <Button label={t('report.share')} icon="upload" variant="secondary" onPress={() => void Share.share({ message: text })} testID="help-report-share-sheet" />
        <Button label={t('common.close')} variant="tertiary" onPress={() => setReading(false)} testID="report-text-close" />
      </Sheet>
    </Page>
  );
}
