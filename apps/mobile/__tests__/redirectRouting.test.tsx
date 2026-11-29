import { Text } from 'react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

import LoadRedirect from '@/app/load/index';
import LoadWeekRedirect from '@/app/load/week';
import StepsRedirect from '@/app/steps';
import PrivacyRedirect from '@/app/settings/privacy';
import EditProfileRedirect from '@/app/profile/edit';
import DeveloperRedirect from '@/app/settings/developer';
import SelfTestRedirect from '@/app/settings/selftest';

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

describe('saved Load week and Steps links', () => {
  it('open the Week range of Training for the same day', async () => {
    await renderRouter({ 'load/week': LoadWeekRedirect, '(tabs)/training': TrainingStub }, { initialUrl: '/load/week?day=2026-11-28' });
    expect(await screen.findByTestId('training-stub')).toBeTruthy();
    expect(screen).toHavePathname('/training');
    expect(screen).toHaveSearchParams({ day: '2026-11-28', range: 'week' });
  });

  it('open Training › Steps with the query kept', async () => {
    await renderRouter({ steps: StepsRedirect, 'training/steps': TrainingStub }, { initialUrl: '/steps?day=2026-11-27' });
    expect(await screen.findByTestId('training-stub')).toBeTruthy();
    expect(screen).toHavePathname('/training/steps');
    expect(screen).toHaveSearchParams({ day: '2026-11-27' });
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

function RawStub() {
  return <Text testID="raw-stub">Raw data</Text>;
}

function DiagnosticsStub() {
  return <Text testID="diagnostics-stub">Diagnostics</Text>;
}

describe('a saved developer link', () => {
  it('ends on Band raw data with its query kept', async () => {
    await renderRouter({ 'settings/developer': DeveloperRedirect, 'band/raw': RawStub }, { initialUrl: '/settings/developer?day=2026-11-28' });
    expect(await screen.findByTestId('raw-stub')).toBeTruthy();
    expect(screen).toHavePathname('/band/raw');
    expect(screen).toHaveSearchParams({ day: '2026-11-28' });
  });

  it('sends the self-test to Band diagnostics', async () => {
    await renderRouter({ 'settings/selftest': SelfTestRedirect, 'band/diagnostics': DiagnosticsStub }, { initialUrl: '/settings/selftest' });
    expect(await screen.findByTestId('diagnostics-stub')).toBeTruthy();
    expect(screen).toHavePathname('/band/diagnostics');
  });
});
