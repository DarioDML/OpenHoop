import { Text } from 'react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

import LoadRedirect from '@/app/load/index';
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
