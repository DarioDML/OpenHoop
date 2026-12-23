import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { useEffect, type ReactElement, type ReactNode } from 'react';
import { BackHandler, Linking, Share } from 'react-native';

import { createFixtureDays } from '@/data/fixtureSource';
import { translate } from '@/i18n';
import { GuideOverlay } from '@/ui/guide/GuideOverlay';
import { GuideProvider, useGuide } from '@/ui/guide/GuideProvider';
import type { TargetId } from '@/ui/guide/targets';
import { TOUR_TARGETS } from '@/ui/guide/tours';
import { TABS, TabBarView } from '@/ui/TabBar';

import { FIXTURE_NOW, withAppData } from './support/appData';

let mockParams: Record<string, string> = {};
let mockPath = '/help';
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), setParams: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  usePathname: () => mockPath,
  useFocusEffect: (effect: () => void) => effect(),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));
const mockCopy = jest.fn(async (_text: string) => true);
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import HomeScreen from '@/app/(tabs)/index';
import SleepScreen from '@/app/(tabs)/sleep';
import TrainingScreen from '@/app/(tabs)/training';
import BandScreen from '@/app/band/index';
import AboutScreen from '@/app/help/about';
import AnswersScreen from '@/app/help/answers';
import HelpScreen from '@/app/help/index';
import LevelsScreen from '@/app/help/levels';
import ReportScreen from '@/app/help/report';
import SupportScreen from '@/app/help/support';
import ToursScreen from '@/app/help/tours';

const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);
const days = createFixtureDays(FIXTURE_NOW);

function guided(children: ReactElement, language: 'en' | 'nl' = 'en'): ReactElement {
  return withAppData(<GuideProvider overlay={<GuideOverlay />}>{children}</GuideProvider>, language, { days }, NOW_S);
}

let registered: (id: TargetId) => boolean = () => false;

function Probe(): null {
  const guide = useGuide();
  registered = (id) => guide?.registry.has(id) ?? false;
  return null;
}

beforeEach(() => {
  mockParams = {};
  mockPath = '/help';
  mockPush.mockClear();
});

describe('Help & about', () => {
  it('lists answers, tours, words, the report, how numbers are made and about, each opening its page', async () => {
    await render(guided(<HelpScreen />));
    await fireEvent.press(screen.getByTestId('help-search'));
    expect(mockPush).toHaveBeenLastCalledWith('/find');
    expect(screen.getByTestId('help-row-tours')).toHaveTextContent(/4 tours/);
    const made = screen.getByTestId('settings-section-accuracy');
    for (const id of ['setting-row-accuracyReport', 'setting-row-calculation', 'help-row-levels']) expect(within(made).getByTestId(id)).toBeTruthy();
    const about = screen.getByTestId('settings-section-about');
    for (const id of ['setting-row-about', 'setting-row-support', 'setting-row-version']) expect(within(about).getByTestId(id)).toBeTruthy();
    expect(screen.getByTestId('setting-row-version-value')).toHaveTextContent(/\d/);
    expect(screen.getByTestId('setting-row-version')).toHaveTextContent(translate('en', 'youHelp.versionOff'), { exact: false });
    const opens: readonly [string, string][] = [
      ['help-row-answers', '/help/answers'],
      ['help-row-tours', '/help/tours'],
      ['setting-row-glossary', '/settings/terms'],
      ['help-row-report', '/help/report'],
      ['setting-row-accuracyReport', '/you/accuracy'],
      ['setting-row-calculation', '/you/accuracy'],
      ['help-row-levels', '/help/levels'],
      ['setting-row-about', '/help/about'],
      ['setting-row-support', '/help/support'],
      ['setting-row-version', '/update'],
    ];
    for (const [id, href] of opens) {
      await fireEvent.press(screen.getByTestId(id));
      expect([id, mockPush.mock.lastCall?.[0]]).toEqual([id, href]);
    }
  });

  it('speaks Dutch', async () => {
    await render(guided(<HelpScreen />, 'nl'));
    expect(screen.getByText(translate('nl', 'youHelp.words'))).toBeTruthy();
    expect(screen.getByText(translate('nl', 'help.row.made'))).toBeTruthy();
  });
});

describe('Answers', () => {
  it('opens with the often asked questions, the first one open, then the topics and more help', async () => {
    await render(guided(<AnswersScreen />));
    const often = screen.getByTestId('help-often');
    expect(within(often).getByTestId('help-rings-answer')).toHaveTextContent(/Each goes from 0 to 100\./);
    expect(within(often).queryByTestId('help-noNumber-answer')).toBeNull();
    await fireEvent.press(screen.getByTestId('help-noNumber-question'));
    expect(screen.getByTestId('help-noNumber-answer')).toBeTruthy();
    expect(screen.queryByTestId('help-rings-answer')).toBeNull();
    for (const id of ['find', 'sync', 'missing', 'alarms', 'accuracy', 'privacy', 'band']) expect(screen.getByTestId(`help-group-${id}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('help-group-sync'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/help/answers', params: { group: 'sync' } });
    const more = screen.getByTestId('help-problems');
    for (const id of ['band', 'selfTest', 'coach']) expect(within(more).getByTestId(`help-row-${id}`)).toBeTruthy();
  });

  it('shows one group, with the linked question open', async () => {
    mockParams = { group: 'sync', open: 'syncOften' };
    await render(guided(<AnswersScreen />));
    expect(screen.queryByTestId('help-often')).toBeNull();
    expect(within(screen.getByTestId('help-found-sync')).getByTestId('help-syncOften-answer')).toBeTruthy();
    expect(screen.queryByTestId('help-pair-answer')).toBeNull();
  });

  it('ignores a group it does not know', async () => {
    mockParams = { group: 'nothing' };
    await render(guided(<AnswersScreen />));
    expect(screen.getByTestId('help-often')).toBeTruthy();
  });

  it('speaks Dutch', async () => {
    await render(guided(<AnswersScreen />, 'nl'));
    expect(screen.getByText(translate('nl', 'help.often'))).toBeTruthy();
    expect(screen.getByText(translate('nl', 'help.q.rings'))).toBeTruthy();
  });
});

describe('the pages under Help & about', () => {
  it('lists the four tours with their stops', async () => {
    await render(guided(<ToursScreen />));
    for (const id of ['today', 'night', 'training', 'band']) expect(within(screen.getByTestId('help-tours')).getByTestId(`help-tour-${id}`)).toBeTruthy();
    expect(screen.getByTestId('help-tour-today')).toHaveTextContent(/5 stops/);
  });

  it('explains the levels and links to the accuracy report', async () => {
    await render(guided(<LevelsScreen />));
    for (const level of ['A', 'B', 'C', 'D']) expect(screen.getByTestId(`help-levels-list-${level}`)).toHaveTextContent(translate('en', `level.${level}` as 'level.A'), { exact: false });
    await fireEvent.press(screen.getByTestId('help-levels-accuracy'));
    expect(mockPush).toHaveBeenLastCalledWith('/you/accuracy');
  });

  it('shows About as a page with everything the sheet had', async () => {
    await render(guided(<AboutScreen />));
    for (const id of ['about', 'about-hero', 'about-version', 'about-update', 'about-whats-new', 'about-licence', 'about-source', 'about-contributors', 'about-third-party', 'about-levels', 'about-terms', 'about-developer', 'about-diagnostics']) {
      expect([id, screen.queryByTestId(id) !== null]).toEqual([id, true]);
    }
    await fireEvent.press(screen.getByTestId('about-levels'));
    expect(mockPush).toHaveBeenLastCalledWith('/help/levels');
  });

  it('shows Support as a page with everything the sheet had', async () => {
    await render(guided(<SupportScreen />));
    for (const id of ['support', 'support-hero', 'donate-amount-3', 'donate-amount-5', 'donate-amount-10', 'donate-amount-other', 'donate-frequency', 'support-donate', 'support-donate-data', 'support-issues', 'support-repo']) {
      expect([id, screen.queryByTestId(id) !== null]).toEqual([id, true]);
    }
  });
});

describe('Show me around', () => {
  it('starts the Today tour from the rings answer and steps through it on the real screen', async () => {
    await render(guided(<AnswersScreen />));
    await fireEvent.press(screen.getByTestId('help-rings-show-me'));
    expect(mockPush).toHaveBeenLastCalledWith('/');
    mockPath = '/';
    await screen.rerender(guided(<HomeScreen />));
    const card = screen.getByTestId('tour-card');
    expect(within(card).getByTestId('tour-count')).toHaveTextContent('1 of 5');
    expect(within(card).getByTestId('tour-hint')).toBeTruthy();
    expect(screen.getByTestId('tour-back').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('tour-next'));
    expect(screen.getByTestId('tour-count')).toHaveTextContent('2 of 5');
    expect(screen.getByTestId('tour-title')).toHaveTextContent('Readiness');
    await fireEvent.press(screen.getByTestId('tour-back'));
    expect(screen.getByTestId('tour-count')).toHaveTextContent('1 of 5');
    await fireEvent.press(screen.getByTestId('tour-stop'));
    expect(screen.queryByTestId('tour-card')).toBeNull();
  });

  it('ends a tour quietly when another screen opens', async () => {
    await render(guided(<ToursScreen />));
    await fireEvent.press(screen.getByTestId('help-tour-band'));
    mockPath = '/band';
    await screen.rerender(guided(<BandScreen />));
    expect(screen.getByTestId('tour-count')).toHaveTextContent('1 of 3');
    mockPath = '/sleep';
    await screen.rerender(guided(<SleepScreen />));
    expect(screen.queryByTestId('tour-card')).toBeNull();
  });

  it('runs a live guide on the real controls and says why a control may be missing', async () => {
    mockParams = { group: 'find', open: 'fixSleep' };
    await render(guided(<AnswersScreen />));
    await fireEvent.press(screen.getByTestId('help-fixSleep-show-me'));
    mockParams = {};
    expect(mockPush).toHaveBeenLastCalledWith(expect.objectContaining({ pathname: '/sleep' }));
    mockPath = '/sleep';
    await screen.rerender(guided(<SleepScreen />));
    expect(screen.getByTestId('guide-count')).toHaveTextContent(/1/);
    await fireEvent.press(screen.getByTestId('guide-why'));
    expect(screen.getByTestId('guide-missing')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('guide-stop'));
    expect(screen.queryByTestId('guide-card')).toBeNull();
  });

  it('can point at every stop of every tour on the real screens', async () => {
    const screens: readonly [string, () => ReactElement, string][] = [
      ['/', () => <HomeScreen />, 'today.'],
      ['/sleep', () => <SleepScreen />, 'night.'],
      ['/training', () => <TrainingScreen />, 'training.'],
      ['/band', () => <BandScreen />, 'band.'],
    ];
    for (const [path, make, prefix] of screens) {
      mockPath = path;
      mockParams = { range: 'day' };
      const view = await render(
        guided(
          <>
            <Probe />
            {make()}
          </>,
        ),
      );
      const missing = TOUR_TARGETS.filter((id) => id.startsWith(prefix) && id !== 'today.plus').filter((id) => !registered(id));
      expect([path, missing]).toEqual([path, []]);
      await view.unmount();
    }
    await render(
      guided(
        <>
          <Probe />
          <TabBarView items={TABS.map((tab, i) => ({ key: tab.name, name: tab.name, label: translate('en', tab.title), focused: i === 0 }))} onSelect={jest.fn()} />
        </>,
      ),
    );
    expect(registered('today.plus') && registered('tabBar.add')).toBe(true);
  }, 30_000);
});

/** Stands in for a control the overlay could measure, so the shades are drawn around it. */
function FakeTarget({ id }: { id: TargetId }): null {
  const registry = useGuide()?.registry ?? null;
  useEffect(() => registry?.register(id, async () => ({ x: 20, y: 300, width: 300, height: 60 })), [registry, id]);
  return null;
}

describe('a report opened from a link', () => {
  it('takes only a known term, rebuilds the link to its page itself and drops anything else', async () => {
    const day = days[days.length - 1]?.day ?? '';
    mockParams = { term: 'hrv', day, metric: '<b>Anything</b>', href: 'https://example.invalid/x' };
    await render(guided(<ReportScreen />));
    expect(screen.getByTestId('report-number')).toHaveTextContent(/^HRV, /);
    expect(screen.queryByText(/Anything/)).toBeNull();
    mockPush.mockClear();
    await fireEvent.press(screen.getByTestId('report-number'));
    expect(mockPush).toHaveBeenCalledWith(`/health/vital/hrv?day=${day}`);
    expect(mockPush).not.toHaveBeenCalledWith(expect.stringContaining('example.invalid'));
  });

  it('shows no number for an unknown term or a day that is not a day', async () => {
    mockParams = { term: 'notATerm', day: '2026-01-01' };
    const view = await render(guided(<ReportScreen />));
    expect(screen.queryByTestId('report-number')).toBeNull();
    await view.unmount();
    mockParams = { term: 'hrv', day: 'yesterday' };
    await render(guided(<ReportScreen />));
    expect(screen.queryByTestId('report-number')).toBeNull();
  });
});

describe('the overlay never traps the user', () => {
  async function liveGuide(withTarget: boolean): Promise<void> {
    mockParams = { group: 'find', open: 'fixSleep' };
    await render(guided(<AnswersScreen />));
    await fireEvent.press(screen.getByTestId('help-fixSleep-show-me'));
    mockParams = {};
    mockPath = '/sleep';
    await screen.rerender(
      guided(
        <>
          <SleepScreen />
          {withTarget ? <FakeTarget id="sleep.editRow" /> : null}
        </>,
      ),
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
  }

  it('lets every touch through around the control in a live guide', async () => {
    await liveGuide(true);
    expect(screen.getByTestId('guide-ring')).toBeTruthy();
    for (const shade of screen.getAllByTestId('guide-dim')) expect(shade.props.pointerEvents).toBe('none');
  });

  it('dims nothing in a live guide when the control is not there', async () => {
    await liveGuide(false);
    expect(screen.getByTestId('guide-card')).toBeTruthy();
    expect(screen.queryByTestId('guide-dim')).toBeNull();
  });

  it('holds the screen during a tour, and Stop and Android back both end it', async () => {
    const listeners: (() => boolean)[] = [];
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      listeners.push(handler as () => boolean);
      return { remove: () => undefined };
    });
    await render(guided(<ToursScreen />));
    await fireEvent.press(screen.getByTestId('help-tour-today'));
    mockPath = '/';
    await screen.rerender(guided(<HomeScreen />));
    expect(screen.getByTestId('guide-dim', { includeHiddenElements: true }).props.pointerEvents).toBe('auto');
    expect(screen.getByTestId('tour-stop')).toBeTruthy();
    await act(async () => {
      expect(listeners.at(-1)?.()).toBe(true);
    });
    expect(screen.queryByTestId('tour-card')).toBeNull();
    spy.mockRestore();
  });
});

describe('Report a problem', () => {
  it('shows the exact text before anything goes out, and only opens the page from there', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockImplementation(async () => undefined);
    mockParams = { term: 'hrv', day: days[days.length - 1]?.day ?? '', calc: 'hrv.rmssd5m@1', coverage: '0.9' };
    await render(guided(<ReportScreen />));
    expect(screen.getByTestId('report-topic-number').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('report-number')).toHaveTextContent(/^HRV, /);
    await fireEvent.changeText(screen.getByTestId('report-what'), 'Missing this morning.');
    await fireEvent.press(screen.getByTestId('report-open'));
    expect(open).not.toHaveBeenCalled();
    const text = screen.getByTestId('report-text');
    expect(text).toHaveTextContent(/HRV, \d{4}-\d{2}-\d{2}; calculation hrv\.rmssd5m@1, coverage 90 %/);
    expect(text).toHaveTextContent(/Missing this morning\./);
    await act(async () => fireEvent.press(screen.getByTestId('report-open-now')));
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/\/issues\/new\?template=wrong-number\.yml&/));
    open.mockRestore();
  });

  it('has testIDs of its own, apart from the health report', async () => {
    await render(guided(<ReportScreen />));
    expect(screen.getByTestId('help-report-share')).toBeTruthy();
    expect(screen.queryByTestId('report-share')).toBeNull();
  });

  it('leaves out what is switched off, in the text and in the address', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await render(guided(<ReportScreen />));
    expect(screen.getByTestId('report-topic-other').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByTestId('report-number')).toBeNull();
    await fireEvent(screen.getByTestId('report-part-appPhone'), 'valueChange', false);
    await fireEvent.press(screen.getByTestId('report-read'));
    expect(screen.getByTestId('report-text')).not.toHaveTextContent(/OpenHoop \d/);
    await act(async () => fireEvent.press(screen.getByTestId('report-copy')));
    expect(mockCopy).toHaveBeenCalledWith(screen.getByTestId('report-text').props.children);
    expect(screen.getByTestId('report-copy')).toHaveTextContent('Copied');
    await act(async () => fireEvent.press(screen.getByTestId('help-report-share-sheet')));
    expect(share).toHaveBeenCalledWith({ message: expect.not.stringMatching(/OpenHoop \d/) as string });
    share.mockRestore();
  });
});
