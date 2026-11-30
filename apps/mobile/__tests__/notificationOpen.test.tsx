import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createFixtureDays } from '@/data/fixtureSource';
import type { OpenedNotification } from '@/data/notifier';
import { useViewRange, type ViewRange } from '@/data/ViewRangeProvider';
import { targetOf } from '@/lib/notificationTargets';

import { FIXTURE_NOW, withAppData } from './support/appData';

const mockPush = jest.fn();
let mockOpened: ((opened: OpenedNotification) => void) | null = null;

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href) },
  useLocalSearchParams: () => ({}),
}));

jest.mock('@/data/notifier', () => ({
  expoNotifier: {
    onOpened: (listener: (opened: OpenedNotification) => void) => {
      mockOpened = listener;
      return () => {
        mockOpened = null;
      };
    },
  },
}));

import { useNotificationOpen } from '@/data/useNotificationOpen';

async function open(opened: OpenedNotification): Promise<void> {
  if (mockOpened === null) throw new Error('no open listener');
  const listener = mockOpened;
  await act(async () => listener(opened));
}

const refreshNotifications = jest.fn(async (): Promise<void> => undefined);
const markInboxRead = jest.fn(async (_ids?: readonly string[]): Promise<void> => undefined);

async function mount(): Promise<void> {
  const wrapper = ({ children }: { children: ReactNode }) => withAppData(children, 'en', { refreshNotifications, markInboxRead });
  await renderHook(() => useNotificationOpen(), { wrapper });
}

beforeEach(() => {
  mockPush.mockClear();
  refreshNotifications.mockClear();
  markInboxRead.mockClear();
});

describe('opening a phone notification', () => {
  it('opens the screen for its kind and marks its inbox entry read', async () => {
    await mount();
    await open({ kind: 'windDown', id: 'wind:1' });
    expect(mockPush).toHaveBeenCalledWith(targetOf('windDown'));
    expect(refreshNotifications).toHaveBeenCalledTimes(1);
    await act(async () => undefined);
    expect(markInboxRead).toHaveBeenCalledWith(['wind:1']);
  });

  it('opens the inbox and leaves the entry unread when the kind is missing or unknown', async () => {
    await mount();
    await open({ kind: null, id: 'sync:1' });
    expect(mockPush).toHaveBeenCalledWith('/notifications');
    await act(async () => undefined);
    expect(markInboxRead).not.toHaveBeenCalled();
  });

  it('opens the screen without marking anything when the tap carries no id', async () => {
    await mount();
    await open({ kind: 'digest', id: null });
    expect(mockPush).toHaveBeenCalledWith(targetOf('digest'));
    await act(async () => undefined);
    expect(markInboxRead).not.toHaveBeenCalled();
  });
});

describe('the period a notification opens', () => {
  const days = createFixtureDays(FIXTURE_NOW);
  const latest = days[days.length - 1]?.day ?? '';
  const past = days[days.length - 10]?.day ?? '';

  async function mountOnPast(): Promise<{ current: ViewRange }> {
    const wrapper = ({ children }: { children: ReactNode }) => withAppData(children, 'en', { days, refreshNotifications, markInboxRead });
    const { result } = await renderHook(
      () => {
        useNotificationOpen();
        return useViewRange();
      },
      { wrapper },
    );
    await act(async () => result.current.setDay(past));
    expect(result.current.day).toBe(past);
    return result;
  }

  it.each(['goal', 'stepsGoal'] as const)('a %s notification opens the current period, not the one last viewed', async (kind) => {
    const view = await mountOnPast();
    await open({ kind, id: null });
    expect(view.current.day).toBe(latest);
    expect(mockPush).toHaveBeenCalledWith(targetOf(kind));
  });

  it.each(['windDown', 'dataAtRisk'] as const)('a %s notification leaves the viewed day alone', async (kind) => {
    const view = await mountOnPast();
    await open({ kind, id: null });
    expect(view.current.day).toBe(past);
  });
});
