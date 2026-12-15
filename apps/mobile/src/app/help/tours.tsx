import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { useGuide } from '@/ui/guide/GuideProvider';
import { TOURS, tourList, type TourId } from '@/ui/guide/tours';
import type { IconName } from '@/ui/Icon';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { useTheme } from '@/ui/theme';

const TOUR_ICON: Readonly<Record<TourId, IconName>> = { today: 'home', night: 'moon', training: 'bolt', band: 'band' };

export default function ToursScreen(): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const guide = useGuide();
  const startTour = (tour: TourId): void => {
    if (guide === null) router.push(TOURS[tour].open);
    else guide.startTour(tour);
  };
  return (
    <SettingsPage title={t('help.tours')} testID="help-tours-page">
      <AppText variant="body" soft>
        {t('help.toursSub')}
      </AppText>
      <View testID="help-tours">
        <ListGroup>
          {tourList(t).map((tour) => (
            <ListRow
              key={tour.id}
              testID={`help-tour-${tour.id}`}
              icon={{ icon: TOUR_ICON[tour.id], color: colors.textSoft, background: colors.surfaceAlt }}
              title={tour.title}
              subtitle={tour.stops}
              onPress={() => startTour(tour.id)}
            />
          ))}
        </ListGroup>
      </View>
    </SettingsPage>
  );
}
