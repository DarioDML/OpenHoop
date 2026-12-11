import { act, render, screen } from '@testing-library/react-native';

import LookingBackScreen from '@/app/you/looking-back/index';
import type { LookBackInput } from '@/data/lookBack/types';

import { FULL_GAPS, bandDays, inputOf } from './support/lookBackData';
import { withAppData } from './support/appData';

const mockLoad = jest.fn<Promise<LookBackInput>, []>();

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true },
  Stack: { Screen: () => null },
  Link: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/data/lookBack/loader', () => ({ lookBackInput: () => mockLoad() }));

function pending(): { promise: Promise<LookBackInput>; resolve: (input: LookBackInput) => void; reject: (error: Error) => void } {
  let resolve: (input: LookBackInput) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<LookBackInput>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('useLookBack', () => {
  beforeEach(() => {
    mockLoad.mockReset();
    jest.useFakeTimers({
      now: new Date('2026-12-28T12:00:00'),
      advanceTimers: true,
      doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'performance', 'hrtime'],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('gives nothing while loading and the input once it is made', async () => {
    const load = pending();
    mockLoad.mockReturnValue(load.promise);
    await render(withAppData(<LookingBackScreen />));
    expect(screen.queryByTestId('looking-back-year')).toBeNull();
    await act(async () => load.resolve(inputOf({ days: bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS }) })));
    expect(screen.getByTestId('looking-back-year')).toBeOnTheScreen();
  });

  it('loads the input once for one set of sources, also after another render', async () => {
    mockLoad.mockResolvedValue(inputOf({ days: bandDays('2026-01-01', '2026-12-31') }));
    const screenTree = withAppData(<LookingBackScreen />);
    const { rerender } = await render(screenTree);
    await rerender(screenTree);
    expect(mockLoad).toHaveBeenCalledTimes(1);
  });

  it('shows no story card when making the input failed', async () => {
    const load = pending();
    mockLoad.mockReturnValue(load.promise);
    await render(withAppData(<LookingBackScreen />));
    await act(async () => load.reject(new Error('failed')));
    expect(screen.queryByTestId('looking-back-year')).toBeNull();
    expect(screen.getByText(/Stories are made on this phone/)).toBeOnTheScreen();
  });
});
