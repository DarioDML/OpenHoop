import { act, render, screen } from '@testing-library/react-native';
import { memo, useEffect, type ReactElement, type ReactNode } from 'react';

import { createFixtureDays } from '@/data/fixtureSource';
import { GuideProvider, useGuide, useGuideSignal, useGuideTarget } from '@/ui/guide/GuideProvider';

import { FIXTURE_NOW, withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  usePathname: () => '/',
  Link: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);
const days = createFixtureDays(FIXTURE_NOW);

const renders = { control: 0, follower: 0 };

/** A control that registers itself and reports signals, as the real ones do. */
const Control = memo(function Control(): null {
  renders.control++;
  useGuideTarget('today.sleep');
  useGuideSignal();
  return null;
});

/** Follows the run, as Help and the overlay do. */
const Follower = memo(function Follower(): null {
  renders.follower++;
  useGuide();
  return null;
});

const Late = memo(function Late(): null {
  useGuideTarget('today.load');
  useEffect(() => undefined, []);
  return null;
});

function app(dayCount: number, late: boolean): ReactElement {
  return withAppData(
    <GuideProvider overlay={null}>
      <Control />
      <Follower />
      {late ? <Late /> : null}
    </GuideProvider>,
    'en',
    { days: days.slice(0, dayCount) },
    NOW_S,
  );
}

beforeEach(() => {
  renders.control = 0;
  renders.follower = 0;
});

describe('the guide provider', () => {
  it('does not re-render the controls when app data changes', async () => {
    await render(app(days.length - 1, false));
    const before = { ...renders };
    await screen.rerender(app(days.length, false));
    await act(async () => undefined);
    expect(renders.control).toBe(before.control);
    expect(renders.follower).toBe(before.follower);
  });

  it('does not re-render anything when a control comes or goes while no guide runs', async () => {
    await render(app(days.length, false));
    const before = { ...renders };
    await screen.rerender(app(days.length, true));
    await screen.rerender(app(days.length, false));
    expect(renders).toEqual(before);
  });

  it('re-renders who follows the run when a tour starts, and the controls not at all', async () => {
    let start: (() => void) | null = null;
    function Starter(): null {
      const guide = useGuide();
      start = () => guide?.startTour('today');
      return null;
    }
    await render(
      withAppData(
        <GuideProvider overlay={null}>
          <Control />
          <Follower />
          <Starter />
        </GuideProvider>,
        'en',
        { days },
        NOW_S,
      ),
    );
    const before = { ...renders };
    await act(async () => start?.());
    expect(renders.control).toBe(before.control);
    expect(renders.follower).toBe(before.follower + 1);
  });
});
