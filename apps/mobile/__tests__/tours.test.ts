import { translate } from '@/i18n';
import { copyText } from '@/i18n/copy';
import type { TFunction } from '@/i18n/useT';
import { TOURS, TOUR_IDS, TOUR_IDLE, TOUR_TARGETS, tourList, tourReducer, tourStopView, type TourEvent, type TourId, type TourState } from '@/ui/guide/tours';

const en: TFunction = (key, params) => translate('en', key, params);
const nl: TFunction = (key, params) => translate('nl', key, params);

function play(tour: TourId, events: readonly TourEvent[]): TourState {
  return events.reduce<TourState>(tourReducer, tourReducer(TOUR_IDLE, { type: 'start', tour }));
}

const next: TourEvent = { type: 'next' };
const back: TourEvent = { type: 'back' };

describe('tours', () => {
  it('have the stops the Help page lists', () => {
    expect(tourList(en)).toEqual([
      { id: 'today', title: 'Today', stops: '5 stops', open: '/' },
      { id: 'night', title: 'Your night', stops: '6 stops', open: { pathname: '/sleep', params: { range: 'day' } } },
      { id: 'training', title: 'Training and Load', stops: '5 stops', open: { pathname: '/training', params: { range: 'day' } } },
      { id: 'band', title: 'Your band', stops: '3 stops', open: '/band' },
    ]);
  });

  it('use every target once, with a title and a text in both languages', () => {
    const targets = TOUR_IDS.flatMap((id) => TOURS[id].stops.map((stop) => stop.target));
    expect(targets).toEqual([...TOUR_TARGETS]);
    for (const id of TOUR_IDS) {
      for (const stop of TOURS[id].stops) {
        for (const t of [en, nl]) {
          expect(copyText(stop.title, t)).not.toBe('');
          expect(copyText(stop.text, t)).not.toMatch(/\{\w+\}/);
        }
      }
    }
  });
});

describe('a tour', () => {
  it('steps forward and back, and ends after its last stop', () => {
    expect(play('band', [next])).toEqual({ kind: 'touring', tour: 'band', index: 1 });
    expect(play('band', [next, back])).toEqual({ kind: 'touring', tour: 'band', index: 0 });
    expect(play('band', [back])).toEqual({ kind: 'touring', tour: 'band', index: 0 });
    expect(play('band', [next, next, next])).toEqual({ kind: 'ended', tour: 'band', how: 'done' });
  });

  it('can be stopped, and ends quietly when its screen is left', () => {
    expect(play('today', [{ type: 'stop' }])).toEqual({ kind: 'ended', tour: 'today', how: 'stopped' });
    expect(play('today', [{ type: 'path', path: '/(tabs)' }])).toEqual({ kind: 'touring', tour: 'today', index: 0 });
    expect(play('night', [{ type: 'path', path: '/sleep?range=day' }, { type: 'path', path: '/sleep/edit' }])).toEqual({ kind: 'ended', tour: 'night', how: 'left' });
  });

  it('does nothing when none runs', () => {
    const over = play('today', [{ type: 'stop' }]);
    for (const event of [next, back, { type: 'stop' } as const, { type: 'path', path: '/coach' } as const]) {
      expect(tourReducer(TOUR_IDLE, event)).toBe(TOUR_IDLE);
      expect(tourReducer(over, event)).toBe(over);
    }
  });
});

describe('the stop card', () => {
  it('names the stop, says what it is, counts and reads it out', () => {
    expect(tourStopView(play('today', [next]), en)).toEqual({
      target: 'today.readiness',
      title: 'Readiness',
      text: 'How ready your body is for effort today. 50 is a usual night for you. From 67 it says High, up to 33 Low.',
      hint: null,
      count: '2 of 5',
      stops: 5,
      index: 1,
      canGoBack: true,
      next: 'Next',
      back: 'Back',
      stop: 'Stop the tour',
      announcement: 'Readiness, 2 of 5. How ready your body is for effort today. 50 is a usual night for you. From 67 it says High, up to 33 Low.',
    });
  });

  it('says how to see how a number was made on the first stop, and Done on the last', () => {
    expect(tourStopView(play('today', []), en)).toMatchObject({ hint: 'Tap any number to see how it was made.', canGoBack: false });
    expect(tourStopView(play('band', [next, next]), nl)).toMatchObject({ next: 'Klaar', count: '3 van 3', hint: null });
    expect(tourStopView(play('band', [next, next, next]), en)).toBeNull();
  });
});
