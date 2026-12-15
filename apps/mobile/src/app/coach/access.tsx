import { useCoach } from '@/coach/CoachContext';
import { promptFor } from '@/coach/controller';
import type { CoachAccess, CoachPrefs } from '@/coach/prefs';
import { useAppData } from '@/data/context';
import { hiddenMetrics } from '@/data/stealth';
import { useT } from '@/i18n/useT';
import { todayIso } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Toggle } from '@/ui/controls';
import { HealthPage } from '@/ui/health/HealthPage';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { fonts, spacing } from '@/ui/theme';

const ACCESS_ROWS: readonly (keyof CoachAccess)[] = ['scores', 'journal', 'sensors', 'event'];

export default function CoachAccessScreen() {
  const { t, language } = useT();
  const { days, userData, updateUserData, settings, journalNotes } = useAppData();
  const { state } = useCoach();
  const prefs = userData.coach;
  const sees = promptFor({ days, today: todayIso(new Date()), language, units: settings.units, prefs, journal: userData.journal, journalNotes, feelingWellDay: userData.feelingWellDay, event: userData.event, hidden: hiddenMetrics(userData.stealthMode) }, state.memory);

  const savePrefs = (next: CoachPrefs): void => {
    void updateUserData({ coach: next });
  };

  return (
    <HealthPage title={t('youPrivacy.coachSet.sees')} tint="coach" testID="coach-access">
      <CapHeader title={t('coach.settings.access')} />
      <ListGroup>
        {ACCESS_ROWS.map((key) => (
          <ListRow
            key={key}
            title={t(`coach.settings.access.${key}`)}
            subtitle={t(`coach.settings.access.${key}Body`)}
            chevron={false}
            right={<Toggle label={t(`coach.settings.access.${key}`)} value={prefs.access[key]} onChange={(value) => savePrefs({ ...prefs, access: { ...prefs.access, [key]: value } })} testID={`coach-access-${key}`} />}
            testID={`coach-access-row-${key}`}
          />
        ))}
        <ListRow
          title={t('coach.settings.access.memory')}
          subtitle={t('coach.settings.access.memoryBody')}
          chevron={false}
          right={<Toggle label={t('coach.settings.access.memory')} value={prefs.memory} onChange={(memory) => savePrefs({ ...prefs, memory })} testID="coach-access-memory" />}
          testID="coach-access-row-memory"
        />
      </ListGroup>

      <CapHeader title={t('coach.settings.seesTitle')} />
      <Card style={{ gap: spacing.md }}>
        <AppText variant="label" muted testID="coach-sees-note">
          {prefs.enabled ? t('coach.settings.seesBody') : t('coach.settings.seesOff')}
        </AppText>
        <AppText variant="caption" selectable muted={!prefs.enabled} style={{ fontFamily: fonts.mono }} testID="coach-sees">
          {sees}
        </AppText>
      </Card>
    </HealthPage>
  );
}
