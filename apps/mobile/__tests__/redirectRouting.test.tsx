import { Text } from 'react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

import LoadRedirect from '@/app/load/index';

function TrainingStub() {
  return <Text testID="training-stub">Training</Text>;
}

describe('a saved /load link', () => {
  it('ends on Training for the same day', async () => {
    await renderRouter({ 'load/index': LoadRedirect, '(tabs)/training': TrainingStub }, { initialUrl: '/load?day=2026-11-28' });
    expect(await screen.findByTestId('training-stub')).toBeTruthy();
    expect(screen).toHavePathname('/training');
    expect(screen).toHaveSearchParams({ day: '2026-11-28' });
  });
});
