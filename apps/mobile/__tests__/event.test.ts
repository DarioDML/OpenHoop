import { buildEventLine, buildSystemPrompt } from '@/coach/context';
import { promptFor } from '@/coach/controller';
import { defaultCoachAccess, defaultCoachPrefs, parseCoachPrefs } from '@/coach/prefs';
import { eventStatus, parseEvent, type TrainingEvent } from '@/data/event';
import { createFixtureDays } from '@/data/fixtureSource';
import { defaultUserData, parseUserData, serializeUserData } from '@/data/userData';
import { translate } from '@/i18n';
import type { Language } from '@/data/types';
import { briefLines, morningPlan } from '@/ui/daily/briefText';

const event: TrainingEvent = { name: 'Spring run', date: '2027-03-10', goal: 'Finish it' };

describe('stored event', () => {
  it('is empty by default and survives a round trip', () => {
    expect(defaultUserData().event).toBeNull();
    expect(parseUserData(null).event).toBeNull();
    expect(parseUserData(serializeUserData({ ...defaultUserData(), event })).event).toEqual(event);
  });

  it('trims texts and keeps the longest allowed ones', () => {
    expect(parseEvent({ name: '  Spring run  ', date: '2027-03-10', goal: '  Finish it ' })).toEqual(event);
    const name = 'n'.repeat(60);
    const goal = 'g'.repeat(120);
    expect(parseEvent({ name, date: '2027-03-10', goal })).toEqual({ name, date: '2027-03-10', goal });
  });

  it.each([
    ['not an object', 'Spring run'],
    ['no name', { date: '2027-03-10' }],
    ['a blank name', { name: '   ', date: '2027-03-10' }],
    ['a name that is too long', { name: 'n'.repeat(61), date: '2027-03-10' }],
    ['a name that is not text', { name: 10, date: '2027-03-10' }],
    ['no date', { name: 'Spring run' }],
    ['a day that does not exist', { name: 'Spring run', date: '2027-02-29' }],
    ['a date in another format', { name: 'Spring run', date: '10-03-2027' }],
    ['a date with a time', { name: 'Spring run', date: '2027-03-10T10:00:00Z' }],
  ])('drops an event with %s', (_label, value) => {
    expect(parseEvent(value)).toBeNull();
  });

  it.each([[undefined], [null], ['  '], [5], ['g'.repeat(121)]])('keeps the event without an unusable goal (%#)', (goal) => {
    expect(parseEvent(goal === undefined ? { name: 'Spring run', date: '2027-03-10' } : { name: 'Spring run', date: '2027-03-10', goal })).toEqual({ ...event, goal: null });
  });
});

describe('event status', () => {
  it('counts down to the day and finishes the day after', () => {
    expect(eventStatus(null, '2027-03-09')).toEqual({ kind: 'none' });
    expect(eventStatus(event, '2027-02-28')).toEqual({ kind: 'upcoming', event, daysLeft: 10 });
    expect(eventStatus(event, '2027-03-09')).toEqual({ kind: 'upcoming', event, daysLeft: 1 });
    expect(eventStatus(event, '2027-03-10')).toEqual({ kind: 'upcoming', event, daysLeft: 0 });
    expect(eventStatus(event, '2027-03-11')).toEqual({ kind: 'finished', event });
  });

  it('counts a leap day and crosses a year', () => {
    expect(eventStatus({ ...event, date: '2028-03-01' }, '2028-02-28')).toMatchObject({ daysLeft: 2 });
    expect(eventStatus({ ...event, date: '2028-02-29' }, '2028-02-29')).toMatchObject({ daysLeft: 0 });
    expect(eventStatus({ ...event, date: '2028-02-29' }, '2028-03-01')).toMatchObject({ kind: 'finished' });
    expect(eventStatus({ ...event, date: '2027-01-02' }, '2026-12-30')).toMatchObject({ daysLeft: 3 });
    expect(eventStatus({ ...event, date: '2026-12-31' }, '2027-01-01')).toMatchObject({ kind: 'finished' });
  });
});

describe('countdown in the morning brief', () => {
  const days = createFixtureDays();
  const index = days.length - 1;
  const t = (language: Language) => (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) => translate(language, key, params);
  const line = (language: Language, today: string) => briefLines(t(language), language, days, index, eventStatus(event, today)).find((entry) => entry.id === 'event')?.text;

  it('says how many days are left in English and Dutch', () => {
    expect(line('en', '2027-02-28')).toBe('10 days to Spring run.');
    expect(line('en', '2027-03-09')).toBe('1 day to Spring run.');
    expect(line('en', '2027-03-10')).toBe('Spring run is today.');
    expect(line('nl', '2027-02-28')).toBe('Nog 10 dagen tot Spring run.');
    expect(line('nl', '2027-03-09')).toBe('Nog 1 dag tot Spring run.');
    expect(line('nl', '2027-03-10')).toBe('Spring run is vandaag.');
  });

  it('says nothing without an event or after it', () => {
    expect(line('en', '2027-03-11')).toBeUndefined();
    expect(briefLines(t('en'), 'en', days, index).some((entry) => entry.id === 'event')).toBe(false);
  });

  it('adds the line to the first plan item without adding an item', () => {
    const plain = morningPlan(t('en'), 'en', days, index, { journal: {}, feelingWellDay: null }, null);
    const counted = morningPlan(t('en'), 'en', days, index, { journal: {}, feelingWellDay: null }, null, false, eventStatus(event, '2027-02-28'));
    expect(counted.map((item) => item.id)).toEqual(plain.map((item) => item.id));
    expect(counted[0]?.reason).toBe(`${plain[0]?.reason} 10 days to Spring run.`);
    expect(counted.slice(1)).toEqual(plain.slice(1));
  });
});

describe('event in the coach prompt', () => {
  const base = { days: [], language: 'en', memory: null } as const;

  it('gives the name, date, days left and goal', () => {
    expect(buildEventLine(event, '2027-02-28')).toBe("The wearer's event: Spring run, date: 2027-03-10, days left: 10, goal: Finish it.");
    expect(buildEventLine({ ...event, goal: null }, '2027-03-10')).toBe("The wearer's event: Spring run, date: 2027-03-10, today.");
    expect(buildEventLine(event, '2027-03-11')).toBe("The wearer's event: Spring run, date: 2027-03-10, already over, goal: Finish it.");
  });

  it('keeps typed line breaks out of the prompt', () => {
    expect(buildEventLine({ ...event, name: 'Spring\nrun', goal: 'Finish\n\nit' }, '2027-02-28')).toBe("The wearer's event: Spring run, date: 2027-03-10, days left: 10, goal: Finish it.");
  });

  it('is in the prompt only when the wearer lets the coach read it', () => {
    const allowed = { ...defaultCoachAccess(), event: true };
    expect(buildSystemPrompt({ ...base, today: '2027-02-28', event, access: allowed })).toContain("The wearer's event: Spring run");
    expect(buildSystemPrompt({ ...base, today: '2027-02-28', access: allowed })).not.toContain("The wearer's event");
    const prefs = { ...defaultCoachPrefs(), access: allowed };
    expect(promptFor({ days: [], today: '2027-02-28', language: 'en', units: 'metric', prefs, event }, [])).toContain('days left: 10');
  });

  it.each([
    ['by default', defaultCoachAccess()],
    ['with every switch off', { scores: false, journal: false, sensors: false, event: false }],
    ['with only the event switch off', { scores: true, journal: true, sensors: true, event: false }],
  ])('sends nothing of the event %s', (_label, access) => {
    const prompt = buildSystemPrompt({ ...base, today: '2027-02-28', event, access });
    for (const part of [event.name, event.date, 'Finish it']) expect(prompt).not.toContain(part);
  });

  it('is off until switched on, also for settings stored before the switch existed', () => {
    expect(defaultCoachAccess().event).toBe(false);
    expect(parseCoachPrefs({ access: { scores: true, journal: true, sensors: true } }).access.event).toBe(false);
    expect(parseCoachPrefs({ access: { event: 'yes' } }).access.event).toBe(false);
    expect(parseCoachPrefs({ access: { event: true } }).access.event).toBe(true);
  });
});
