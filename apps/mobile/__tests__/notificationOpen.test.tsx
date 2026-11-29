import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { OpenedNotification } from '@/data/notifier';
import { targetOf } from '@/lib/notificationTargets';

import { withAppData } from './support/appData';

const mockPush = jest.fn();
let mockOpened: ((opened: OpenedNotification) => void) | null = null;

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href) },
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

function open(opened: OpenedNotification): void {
  if (mockOpened === null) throw new Error('no open listener');
  const listener = mockOpened;
  act(() => listener(opened));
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
    open({ kind: 'windDown', id: 'wind:1' });
    expect(mockPush).toHaveBeenCalledWith(targetOf('windDown'));
    expect(refreshNotifications).toHaveBeenCalledTimes(1);
    await act(async () => undefined);
    expect(markInboxRead).toHaveBeenCalledWith(['wind:1']);
  });

  it('opens the inbox and leaves the entry unread when the kind is missing or unknown', async () => {
    await mount();
    open({ kind: null, id: 'sync:1' });
    expect(mockPush).toHaveBeenCalledWith('/home/notifications');
    await act(async () => undefined);
    expect(markInboxRead).not.toHaveBeenCalled();
  });

  it('opens the screen without marking anything when the tap carries no id', async () => {
    await mount();
    open({ kind: 'digest', id: null });
    expect(mockPush).toHaveBeenCalledWith(targetOf('digest'));
    await act(async () => undefined);
    expect(markInboxRead).not.toHaveBeenCalled();
  });
});
