import { defaultPhoneBuzzPrefs, parsePhoneBuzz, type PhoneBuzzPrefs } from '@/data/phoneBuzz';
import { bandToBuzz, buzzRules, pushPhoneBuzz } from '@/data/phoneBuzzRules';
import { defaultUserData, parseUserData, serializeUserData } from '@/data/userData';

const QUIET = { quietStart: '22:00', quietEnd: '07:00' };
const ON: PhoneBuzzPrefs = { on: true, calls: true, callsInQuiet: true, alarms: false, apps: ['com.example.chat'] };
const BAND = { address: '02:00:00:00:00:01', messages: { hello: 'aa00', call: 'aa01', alarm: 'aa02', app: 'aa03', stop: 'aa04', wristAt: 20, eventAt: 10, doubleTap: 14 } };

function recorder() {
  const calls: { name: string; json: string | null }[] = [];
  return {
    calls,
    native: {
      configure: (json: string) => {
        calls.push({ name: 'configure', json });
        return true;
      },
      clear: () => void calls.push({ name: 'clear', json: null }),
      sendRules: (json: string) => void calls.push({ name: 'sendRules', json }),
    },
  };
}

describe('phone buzz preferences', () => {
  it('is off until the wearer turns it on', () => {
    expect(defaultUserData().phoneBuzz).toEqual({ on: false, calls: true, callsInQuiet: false, alarms: true, apps: [] });
    expect(parseUserData('{}').phoneBuzz).toEqual(defaultPhoneBuzzPrefs());
  });

  it('survives being saved', () => {
    expect(parseUserData(serializeUserData({ ...defaultUserData(), phoneBuzz: ON })).phoneBuzz).toEqual(ON);
  });

  it('keeps only real package names, once, up to a hundred', () => {
    const many = Array.from({ length: 120 }, (_, i) => `com.example.app${i}`);
    expect(parsePhoneBuzz({ on: true, apps: ['com.example.chat', 'com.example.chat', 'nodots', '', 'a b.c', 7, null] }).apps).toEqual(['com.example.chat']);
    expect(parsePhoneBuzz({ apps: many }).apps).toHaveLength(100);
  });

  it('reads broken input as the defaults', () => {
    for (const broken of [undefined, null, 'on', [], { on: 'yes', calls: 1, apps: 'all' }]) expect(parsePhoneBuzz(broken)).toEqual(defaultPhoneBuzzPrefs());
  });
});

describe('buzzRules', () => {
  it('gives the add-on minutes after midnight', () => {
    expect(buzzRules(ON, QUIET)).toEqual({ ...ON, quietStart: 1320, quietEnd: 420 });
  });

  it('means no quiet hours when a clock cannot be read', () => {
    expect(buzzRules(ON, { quietStart: 'late', quietEnd: '07:00' })).toMatchObject({ quietStart: 0, quietEnd: 0 });
  });
});

describe('bandToBuzz', () => {
  it('is the paired band, never the demo or one that was unpaired', () => {
    expect(bandToBuzz('band', '02:00:00:00:00:01', false)).toBe('02:00:00:00:00:01');
    expect(bandToBuzz('band', '02:00:00:00:00:01', true)).toBeNull();
    expect(bandToBuzz('demo', '02:00:00:00:00:01', false)).toBeNull();
    expect(bandToBuzz('band', null, false)).toBeNull();
  });
});

describe('pushPhoneBuzz', () => {
  it('hands over the band and the rules when on', () => {
    const { native, calls } = recorder();
    pushPhoneBuzz(native, ON, QUIET, BAND);
    expect(calls.map((call) => call.name)).toEqual(['configure', 'sendRules']);
    expect(JSON.parse(calls[0]?.json ?? '')).toEqual(BAND);
    expect(JSON.parse(calls[1]?.json ?? '')).toEqual(buzzRules(ON, QUIET));
  });

  it.each([
    ['off', { ...ON, on: false }, BAND],
    ['without a band', ON, null],
  ])('forgets the band and stops the add-on when %s', (_name, prefs, band) => {
    const { native, calls } = recorder();
    pushPhoneBuzz(native, prefs, QUIET, band);
    expect(calls.map((call) => call.name)).toEqual(['clear', 'sendRules']);
    expect(JSON.parse(calls[1]?.json ?? '')).toMatchObject({ on: false, apps: [] });
  });

  it('stops the add-on when the band address cannot be used', () => {
    const { native, calls } = recorder();
    pushPhoneBuzz({ ...native, configure: () => false }, ON, QUIET, { ...BAND, address: 'demo' });
    expect(calls.map((call) => call.name)).toEqual(['clear', 'sendRules']);
    expect(JSON.parse(calls[1]?.json ?? '')).toMatchObject({ on: false });
  });
});
