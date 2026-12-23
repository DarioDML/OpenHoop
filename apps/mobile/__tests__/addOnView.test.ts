import { BUZZ, type AddOn, type AddOnState } from '@/data/addOns';
import { defaultUserData, type UserData } from '@/data/userData';
import { translate } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { groupOf, menuLine, statusOf } from '@/ui/addOns/addOnView';

const t: TFunction = (key, params) => translate('en', key, params);
const base = defaultUserData();
const data = (on: boolean): UserData => ({ ...base, phoneBuzz: { ...base.phoneBuzz, on } });
const SECOND: AddOn = { ...BUZZ, name: 'Second', isOn: () => true };

describe('groupOf', () => {
  it.each<[AddOnState, boolean, string]>([
    ['missing', false, 'available'],
    ['ready', true, 'installed'],
    ['ready', false, 'installed'],
    ['no-access', true, 'todo'],
    ['no-access', false, 'installed'],
    ['outdated', false, 'todo'],
    ['other-key', false, 'todo'],
  ])('puts %s (on: %s) under %s', (state, on, group) => {
    expect(groupOf(state, on)).toBe(group);
  });
});

describe('statusOf', () => {
  it('shows a running download over every state', () => {
    expect(statusOf({ state: 'outdated', on: true, step: { kind: 'busy', fraction: 0 } }).text).toBe('addOns.status.busy');
  });

  it('never calls a missing step urgent while the add-on is off', () => {
    expect(statusOf({ state: 'no-access', on: false, step: { kind: 'idle' } }).tone).toBe('muted');
  });
});

describe('menuLine', () => {
  it.each<[AddOnState, boolean, string, boolean]>([
    ['missing', false, '1 add-on you can install', false],
    ['ready', true, 'All installed', false],
    ['no-access', false, 'All installed', false],
    ['no-access', true, 'OpenHoop Buzz needs one more step', true],
    ['outdated', false, 'OpenHoop Buzz needs an update', true],
    ['other-key', false, 'OpenHoop Buzz can’t work with OpenHoop', true],
  ])('%s (on: %s) reads "%s"', (state, on, text, urgent) => {
    expect(menuLine([state], data(on), t)).toEqual({ text, urgent });
  });

  it('counts, and names the most pressing one first', () => {
    const both = [BUZZ, SECOND];
    expect(menuLine(['missing', 'missing'], data(false), t, both).text).toBe('2 add-ons you can install');
    expect(menuLine(['outdated', 'outdated'], data(false), t, both).text).toBe('2 add-ons need an update');
    expect(menuLine(['missing', 'no-access'], data(false), t, both)).toEqual({ text: 'Second needs one more step', urgent: true });
  });
});
