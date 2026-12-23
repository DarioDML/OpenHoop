import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { draftFromSession, MAX_DRAFT_AGE_S, parseLiveDraft, serializeLiveDraft, sessionFromDraft, type LiveDraft } from '@/data/liveDraft';
import { IDLE_SESSION, liveReducer } from '@/data/liveSession';
import type { LockScreenContent } from '@/data/lockScreenSet';
import { LIVE_DRAFT_ITEM, readLiveDraft } from '@/lib/liveDraftStore';

import { withAppData } from './support/appData';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
  getItem: (key: string) => mockStore.get(key) ?? null,
  setItem: (key: string, value: string) => {
    mockStore.set(key, value);
  },
}));

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockShown: LockScreenContent[] = [];
const mockEnd = jest.fn(async () => undefined);
jest.mock('@/lib/lockScreenNative', () => ({
  LOCK_SCREEN_ACTIONS: ['setDone', 'skipRest', 'restEnd'],
  lockScreen: {
    available: () => true,
    show: async (content: LockScreenContent) => {
      mockShown.push(content);
      return true;
    },
    end: () => mockEnd(),
    onAction: () => () => undefined,
  },
}));

import LiveActivityScreen from '@/app/activity/live';

const NOW = 1_800_000_000;
const draft = (over: Partial<LiveDraft> = {}): LiveDraft => ({ type: 'walking', gps: false, startedAt: NOW - 3600, pausedAt: null, paused: [], ...over });
const stored = (): string | null => mockStore.get(LIVE_DRAFT_ITEM) ?? null;

describe('stored live workout', () => {
  it('reads back what it wrote, running or paused', () => {
    const running = draft({ paused: [{ start: NOW - 3000, end: NOW - 2700 }] });
    expect(parseLiveDraft(serializeLiveDraft(running), NOW)).toEqual(running);
    const paused = draft({ pausedAt: NOW - 60 });
    expect(parseLiveDraft(serializeLiveDraft(paused), NOW)).toEqual(paused);
  });

  it('turns a session into a draft and back without losing the start or the pauses', () => {
    let session = liveReducer(IDLE_SESSION, { kind: 'start', at: NOW - 600 });
    session = liveReducer(session, { kind: 'pause', at: NOW - 500 });
    session = liveReducer(session, { kind: 'resume', at: NOW - 400 });
    session = liveReducer(session, { kind: 'pause', at: NOW - 100 });
    const saved = draftFromSession(session, 'running', true);
    expect(saved).toEqual({ type: 'running', gps: true, startedAt: NOW - 600, pausedAt: NOW - 100, paused: [{ start: NOW - 500, end: NOW - 400 }] });
    expect(saved === null ? null : sessionFromDraft(saved)).toEqual({ ...session, points: [] });
    expect(draftFromSession(IDLE_SESSION, 'running', false)).toBeNull();
    expect(draftFromSession(liveReducer(session, { kind: 'stop', at: NOW }), 'running', false)).toBeNull();
  });

  it('drops a workout older than the cap or one that starts in the future', () => {
    expect(parseLiveDraft(serializeLiveDraft(draft({ startedAt: NOW - MAX_DRAFT_AGE_S })), NOW)).not.toBeNull();
    expect(parseLiveDraft(serializeLiveDraft(draft({ startedAt: NOW - MAX_DRAFT_AGE_S - 1 })), NOW)).toBeNull();
    expect(parseLiveDraft(serializeLiveDraft(draft({ startedAt: NOW + 5 })), NOW)).toBeNull();
  });

  it('reads anything malformed as no workout', () => {
    for (const raw of [null, '', 'none', '{}', '[]', 'null', '{"v":2}']) expect(parseLiveDraft(raw, NOW)).toBeNull();
    const bad: unknown[] = [
      { ...draft(), type: 'skydiving' },
      { ...draft(), gps: 'no' },
      { ...draft(), startedAt: 1.5 },
      { ...draft(), pausedAt: NOW + 10 },
      { ...draft(), pausedAt: NOW - 7200 },
      { ...draft(), paused: [{ start: NOW - 7200, end: NOW - 7100 }] },
      { ...draft(), paused: [{ start: NOW - 100, end: NOW - 200 }] },
      { ...draft(), paused: [{ start: NOW - 300, end: NOW - 200 }, { start: NOW - 250, end: NOW - 100 }] },
      { ...draft(), pausedAt: NOW - 300, paused: [{ start: NOW - 250, end: NOW - 200 }] },
    ];
    for (const value of bad) expect(parseLiveDraft(JSON.stringify({ v: 1, ...(value as object) }), NOW)).toBeNull();
  });
});

describe('live screen keeps its workout outside the app', () => {
  beforeEach(() => {
    mockStore.clear();
    mockShown.length = 0;
    mockParams = {};
    jest.clearAllMocks();
  });

  it('stores the start and every pause, shows an ongoing notice, and clears both on stop', async () => {
    mockParams = { type: 'walking' };
    const saveActivity = jest.fn(async () => 9);
    await render(withAppData(<LiveActivityScreen />, 'en', { saveActivity }));
    expect(stored()).toBeNull();
    await fireEvent.press(screen.getByTestId('live-begin'));
    const started = readLiveDraft(Math.floor(Date.now() / 1000));
    expect(started).toMatchObject({ type: 'walking', gps: false, pausedAt: null, paused: [] });
    const notice = mockShown[mockShown.length - 1];
    expect(notice?.title).toBe('Walking');
    expect(notice?.elapsedFromMs).toBe((started?.startedAt ?? 0) * 1000);

    await fireEvent.press(screen.getByTestId('live-pause'));
    expect(readLiveDraft(Math.floor(Date.now() / 1000))?.pausedAt).not.toBeNull();
    expect(mockShown[mockShown.length - 1]?.elapsedFromMs).toBe(0);

    await fireEvent(screen.getByTestId('live-stop'), 'longPress');
    expect(readLiveDraft(Math.floor(Date.now() / 1000))).toBeNull();
    expect(mockEnd).toHaveBeenCalled();
  });

  it('forgets a running workout that is closed on purpose', async () => {
    mockParams = { type: 'walking' };
    const view = await render(withAppData(<LiveActivityScreen />, 'en'));
    await fireEvent.press(screen.getByTestId('live-begin'));
    expect(readLiveDraft(Math.floor(Date.now() / 1000))).not.toBeNull();
    await act(async () => view.unmount());
    expect(readLiveDraft(Math.floor(Date.now() / 1000))).toBeNull();
  });

  it('picks a workout up after the app was closed, with its start and pauses, and saves it whole', async () => {
    const nowS = Math.floor(Date.now() / 1000);
    const left = draft({ type: 'hiking', startedAt: nowS - 3600, paused: [{ start: nowS - 3000, end: nowS - 2400 }] });
    mockStore.set(LIVE_DRAFT_ITEM, serializeLiveDraft(left));
    mockParams = { type: 'hiking', restore: '1' };
    const saveActivity = jest.fn(async () => 9);
    const startLive = jest.fn(async () => undefined);
    await render(withAppData(<LiveActivityScreen />, 'en', { saveActivity, startLive }));
    expect(screen.getByTestId('live-status')).toHaveTextContent(/Recording/);
    expect(screen.getByTestId('live-restored')).toBeTruthy();
    expect(screen.getByTestId('live-elapsed')).toHaveTextContent(/^50:0\d$/);
    expect(startLive).toHaveBeenCalled();

    await fireEvent(screen.getByTestId('live-stop'), 'longPress');
    expect(saveActivity).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'live', type: 'hiking', start: left.startedAt, paused: left.paused }),
    );
    expect(readLiveDraft(Math.floor(Date.now() / 1000))).toBeNull();
  });
});
