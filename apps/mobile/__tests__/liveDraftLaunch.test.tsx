import { render } from '@testing-library/react-native';
import { router } from 'expo-router';
import type * as ReactNative from 'react-native';

import { serializeLiveDraft } from '@/data/liveDraft';
import { LIVE_DRAFT_ITEM } from '@/lib/liveDraftStore';

import { withAppData } from './support/appData';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
  getItem: (key: string) => mockStore.get(key) ?? null,
  setItem: (key: string, value: string) => {
    mockStore.set(key, value);
  },
}));
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual<typeof ReactNative>('react-native');
  return { Redirect: ({ href }: { href: string }) => <Text testID="redirect">{href}</Text>, router: { push: jest.fn() } };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router/js-tabs', () => {
  const { Text } = jest.requireActual<typeof ReactNative>('react-native');
  const Tabs = Object.assign(() => <Text testID="tabs">tabs</Text>, { Screen: () => null });
  return { Tabs };
});

import TabsLayout from '@/app/(tabs)/_layout';

describe('starting the app after it was closed during a workout', () => {
  beforeEach(() => {
    mockStore.clear();
    jest.mocked(router.push).mockClear();
  });

  it('opens the unfinished workout once', async () => {
    const nowS = Math.floor(Date.now() / 1000);
    mockStore.set(LIVE_DRAFT_ITEM, serializeLiveDraft({ type: 'walking', gps: false, startedAt: nowS - 900, pausedAt: null, paused: [] }));
    const view = await render(withAppData(<TabsLayout />, 'en'));
    await view.rerender(withAppData(<TabsLayout />, 'en'));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/activity/live', params: { type: 'walking', restore: '1' } });
  });

  it('opens nothing when no workout was left running', async () => {
    await render(withAppData(<TabsLayout />, 'en'));
    expect(router.push).not.toHaveBeenCalled();
  });

  it('opens nothing for a workout left running past the cap', async () => {
    const nowS = Math.floor(Date.now() / 1000);
    mockStore.set(LIVE_DRAFT_ITEM, serializeLiveDraft({ type: 'walking', gps: false, startedAt: nowS - 2 * 86_400, pausedAt: null, paused: [] }));
    await render(withAppData(<TabsLayout />, 'en'));
    expect(router.push).not.toHaveBeenCalled();
  });
});
