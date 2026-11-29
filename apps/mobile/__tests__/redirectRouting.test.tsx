import { Text } from 'react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

import LoadRedirect from '@/app/load/index';
import PrivacyRedirect from '@/app/settings/privacy';
import EditProfileRedirect from '@/app/profile/edit';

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

function YouStub() {
  return <Text testID="you-stub">You</Text>;
}

describe('saved settings links', () => {
  it('open the privacy section of You', async () => {
    await renderRouter({ 'settings/privacy': PrivacyRedirect, 'you/index': YouStub }, { initialUrl: '/settings/privacy' });
    expect(await screen.findByTestId('you-stub')).toBeTruthy();
    expect(screen).toHavePathname('/you');
    expect(screen).toHaveSearchParams({ section: 'privacy' });
  });

  it('open Edit profile under You', async () => {
    await renderRouter({ 'profile/edit': EditProfileRedirect, 'you/edit': YouStub }, { initialUrl: '/profile/edit' });
    expect(await screen.findByTestId('you-stub')).toBeTruthy();
    expect(screen).toHavePathname('/you/edit');
  });
});
