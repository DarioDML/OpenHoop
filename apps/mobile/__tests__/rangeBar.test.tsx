import { fireEvent, render, screen } from '@testing-library/react-native';

import { createFixtureDays } from '@/data/fixtureSource';
import { rangeLabel, rangeWindow } from '@/data/viewRange';
import { RangeBar } from '@/ui/range/RangeBar';

import { withAppData } from './support/appData';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: (href: string) => mockPush(href), back: jest.fn(), replace: jest.fn(), setParams: jest.fn() },
  useLocalSearchParams: () => mockParams,
}));

const days = createFixtureDays(new Date('2026-11-29T12:00:00Z'));
const latest = days[days.length - 1]?.day ?? '';

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-11-29T12:00:00') });
  mockPush.mockClear();
  mockParams = {};
});

afterEach(() => {
  jest.useRealTimers();
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
});

describe('rangeLabel', () => {
  it.each([
    ['day', '2026-11-29', 'Sun 29 Nov'],
    ['week', '2026-11-27', '23 – 29 Nov'],
    ['week', '2026-12-01', '30 Nov – 6 Dec'],
    ['week', '2026-12-31', '28 Dec – 3 Jan'],
    ['month', '2026-11-27', 'November 2026'],
    ['6m', '2026-11-27', 'Jun – Nov 2026'],
    ['6m', '2026-03-10', 'Oct 2025 – Mar 2026'],
    ['year', '2026-11-27', 'Dec 2025 – Nov 2026'],
  ] as const)('labels %s around %s as %s', (range, day, label) => {
    expect(rangeLabel(rangeWindow(day, range), range, 'en')).toBe(label);
  });
});

describe('RangeBar', () => {
  it('fits all five segments at 360 dp, font 1.3, in Dutch', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(withAppData(<RangeBar />, 'nl', { days }));
    expect(screen.getByTestId('range-bar').props.accessibilityLabel).toBe('Periode');
    for (const label of ['Dag', 'Week', 'Maand', '6M', 'Jaar']) {
      const text = screen.getByText(label);
      expect(text.props.numberOfLines).toBe(1);
      expect(text.props.adjustsFontSizeToFit).toBe(true);
      expect(text.props.minimumFontScale).toBe(0.7);
    }
    expect(screen.getByTestId('range-6m').props.accessibilityLabel).toBe('6 maanden');
    expect(screen.getByTestId('range-label')).toHaveTextContent('zo 29 nov');
  });

  it('shows only the ranges a screen offers', async () => {
    await render(withAppData(<RangeBar ranges={['day', 'week', 'month']} />, 'en', { days }));
    expect(screen.getByTestId('range-month')).toBeTruthy();
    expect(screen.queryByTestId('range-6m')).toBeNull();
    expect(screen.queryByTestId('range-year')).toBeNull();
  });

  it('disables the stepper beyond the latest day with data', async () => {
    await render(withAppData(<RangeBar />, 'en', { days }));
    expect(latest).toBe('2026-11-29');
    expect(screen.getByTestId('range-later').props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(screen.getByTestId('range-earlier'));
    expect(screen.getByTestId('range-label')).toHaveTextContent('Sat 28 Nov');
    expect(screen.getByTestId('range-later').props.accessibilityState).toEqual({ disabled: false });
    await fireEvent.press(screen.getByTestId('range-later'));
    expect(screen.getByTestId('range-label')).toHaveTextContent('Sun 29 Nov');
    expect(screen.getByTestId('range-later').props.accessibilityState).toEqual({ disabled: true });
  });

  it('steps a whole range at a time and stops at the week holding the latest day', async () => {
    await render(withAppData(<RangeBar />, 'en', { days }));
    await fireEvent.press(screen.getByTestId('range-week'));
    expect(screen.getByTestId('range-week').props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByTestId('range-label')).toHaveTextContent('23 – 29 Nov');
    expect(screen.getByTestId('range-later').props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(screen.getByTestId('range-earlier'));
    expect(screen.getByTestId('range-label')).toHaveTextContent('16 – 22 Nov');
  });

  it('opens the date picker on the shown day from the label', async () => {
    await render(withAppData(<RangeBar />, 'en', { days }));
    await fireEvent.press(screen.getByTestId('range-earlier'));
    await fireEvent.press(screen.getByTestId('range-label'));
    expect(mockPush).toHaveBeenCalledWith('/home/date-picker?day=2026-11-28&mode=view');
    expect(screen.getByTestId('range-label').props.accessibilityLabel).toBe('Pick a day, Sat 28 Nov');
  });

  it('stops on the first day with data instead of jumping to today', async () => {
    expect(days[0]?.day).toBe('2026-10-21');
    mockParams = { day: '2026-11-15' };
    await render(withAppData(<RangeBar />, 'en', { days }));
    await fireEvent.press(screen.getByTestId('range-month'));
    await fireEvent.press(screen.getByTestId('range-earlier'));
    expect(screen.getByTestId('range-label')).toHaveTextContent('October 2026');
    expect(screen.getByTestId('range-earlier').props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(screen.getByTestId('range-day'));
    expect(screen.getByTestId('range-label')).toHaveTextContent('Wed 21 Oct');
  });

  it('disables both steps with no data', async () => {
    await render(withAppData(<RangeBar />, 'en', { days: [] }));
    expect(screen.getByTestId('range-earlier').props.accessibilityState).toEqual({ disabled: true });
    expect(screen.getByTestId('range-later').props.accessibilityState).toEqual({ disabled: true });
  });
});
