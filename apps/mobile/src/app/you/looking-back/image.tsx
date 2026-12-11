import { useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState, type ReactElement } from 'react';
import { Platform, View } from 'react-native';

import { defaultFacts, IMAGE_PIXELS, keepAvailable, lookBackImageName, toggleFact, MAX_FACTS, type FactKind, type ImageFormat } from '@/data/lookBack/imageFacts';
import { useAppData } from '@/data/context';
import { buildYearStory } from '@/data/lookBack/buildYearStory';
import { useLookBack } from '@/data/lookBack/useLookBack';
import { saveSnapshotImage, ShareUnavailableError, shareSnapshotImage, type CardHandle } from '@/data/shareImage';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { todayIso } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button, Segmented } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { ListGroup } from '@/ui/ListGroup';
import { factText } from '@/ui/lookBack/imageText';
import { dialsSpoken } from '@/ui/lookBack/MonthDials';
import { yearOf } from '@/ui/lookBack/rowState';
import { longDate } from '@/ui/lookBack/storyText';
import { YearImage } from '@/ui/lookBack/YearImage';
import { ToggleRow } from '@/ui/manage/rows';
import { Screen } from '@/ui/Screen';
import { spacing, useTheme } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

import type { Story } from '@/data/lookBack/types';

function ImageBody({ story }: { story: Story }): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const cardRef = useRef<CardHandle>(null);
  const [format, setFormat] = useState<ImageFormat>('story');
  const [chosen, setChosen] = useState<FactKind[]>(() => defaultFacts(story.facts));
  const [dials, setDials] = useState(true);
  const [dates, setDates] = useState(false);
  const [busy, setBusy] = useState<'share' | 'save' | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [saved, setSaved] = useState(false);
  const busyRef = useRef(false);
  const on = useMemo(() => keepAvailable(chosen, story.facts), [chosen, story.facts]);
  const locked = busy !== null;
  const band = story.source === 'band';
  const spoken = useMemo(() => {
    const parts = [t(band ? 'lookBack.image.days.band' : 'lookBack.image.days.measured', { days: story.measured })];
    if (dates) parts.push(t('lookBack.image.dates.range', { first: longDate(story.firstDay, language), last: longDate(story.lastDay, language) }));
    for (const fact of story.facts) {
      if (!on.includes(fact.kind)) continue;
      const copy = factText(fact, t, language, band);
      parts.push(`${copy.number}${copy.unit === null ? '' : ` ${copy.unit}`} ${copy.caption}`);
    }
    if (dials) parts.push(dialsSpoken(t, language, story.dials, 'plain'));
    return t('lookBack.image.preview', { format: t(format === 'story' ? 'lookBack.image.format.story' : 'lookBack.image.format.square'), year: story.year, content: parts.join('. ') });
  }, [t, language, story, band, on, dials, dates, format]);

  const change = <V,>(set: (value: V) => void): ((value: V) => void) => (value) => {
    setSaved(false);
    set(value);
  };

  const run = async (kind: 'share' | 'save'): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    const size = IMAGE_PIXELS[format];
    const name = lookBackImageName(story.year, format, Date.now());
    setBusy(kind);
    setError(null);
    setSaved(false);
    try {
      if (kind === 'share') await shareSnapshotImage(cardRef, name, size);
      else if ((await saveSnapshotImage(cardRef, name, Platform.OS === 'ios' ? 'ios' : 'android', size)).kind === 'saved') setSaved(true);
    } catch (failure) {
      if (kind === 'save') setError('activity.share.saveError');
      else setError(failure instanceof ShareUnavailableError ? 'error.shareUnavailable' : 'activity.share.error');
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  return (
    <Screen
      tint="load"
      testID="looking-back-image"
      header={
        <>
          <TopBar title={t('lookBack.image.title')} />
          <Segmented
            testID="image-format"
            value={format}
            onChange={change(setFormat)}
            disabled={locked}
            options={[
              { value: 'story', label: t('lookBack.image.format.story') },
              { value: 'square', label: t('lookBack.image.format.square') },
            ]}
          />
        </>
      }>
      <View style={{ alignItems: 'center' }} accessible accessibilityLabel={spoken} testID="image-preview">
        <YearImage ref={cardRef} story={story} format={format} facts={on} dials={dials} dates={dates} />
      </View>
      <AppText variant="label" muted accessibilityRole="header">
        {t('lookBack.image.facts')}
      </AppText>
      <ListGroup>
        {story.facts.map((fact) => {
          const checked = on.includes(fact.kind);
          return (
            <ToggleRow
              key={fact.kind}
              title={factText(fact, t, language, band).label}
              value={checked}
              disabled={locked || (!checked && on.length >= MAX_FACTS)}
              hint={!checked && on.length >= MAX_FACTS ? t('lookBack.image.limit') : undefined}
              onChange={change((value: boolean) => setChosen(toggleFact(on, fact.kind, value)))}
              testID={`image-fact-${fact.kind}`}
            />
          );
        })}
      </ListGroup>
      <ListGroup>
        <ToggleRow title={t('lookBack.image.dials')} subtitle={t('lookBack.image.dialsSub')} value={dials} onChange={change(setDials)} disabled={locked} testID="image-dials" />
        <ToggleRow title={t('lookBack.image.dates')} subtitle={t('lookBack.image.datesSub')} value={dates} onChange={change(setDates)} disabled={locked} testID="image-dates" />
      </ListGroup>
      <Card tone="outline" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md }}>
        <Icon name="shield" size={20} color={colors.textMuted} />
        <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
          <AppText variant="body" style={{ fontWeight: '600' }}>
            {t('lookBack.image.privacy.title')}
          </AppText>
          <AppText variant="body" muted>
            {t('lookBack.image.privacy.body')}
          </AppText>
        </View>
      </Card>
      {error !== null ? (
        <AppText variant="body" color={colors.negative} testID="image-error" accessibilityLiveRegion="polite">
          {t(error)}
        </AppText>
      ) : null}
      {saved ? (
        <AppText variant="body" color={colors.positive} testID="image-saved" accessibilityLiveRegion="polite">
          {t('lookBack.image.saved')}
        </AppText>
      ) : null}
      <Button label={t('lookBack.image.share')} onPress={() => void run('share')} disabled={locked} testID="image-share" />
      <Button label={t('lookBack.image.save')} variant="soft" onPress={() => void run('save')} disabled={locked} testID="image-save" />
    </Screen>
  );
}

export default function LookBackImageScreen(): ReactElement | null {
  const params = useLocalSearchParams<{ year?: string }>();
  const { t } = useT();
  const { userData } = useAppData();
  const input = useLookBack();
  const today = useMemo(() => todayIso(new Date()), []);
  const year = yearOf(params.year, today);
  const story = useMemo(() => (input === null || !userData.yearStory ? null : buildYearStory(input, year, today)), [input, userData.yearStory, year, today]);
  if (story === null) {
    return (
      <Screen tint="load" testID="looking-back-image" header={<TopBar title={t('lookBack.image.title')} />}>
        {input === null ? null : (
          <AppText variant="body" muted testID="image-none">
            {userData.yearStory ? t('lookBack.image.none', { year }) : t('lookBack.row.off')}
          </AppText>
        )}
      </Screen>
    );
  }
  return <ImageBody story={story} key={story.year} />;
}
