import { HOME_LAYOUT_VERSION, HOME_SECTIONS, USER_DATA_KEY, defaultUserData, parseUserData, serializeUserData, type HomeSection } from '@/data/userData';
import { UNREADABLE_USER_DATA_KEY, keepUnreadableUserData, persistHomeLayoutVersion } from '@/data/homeLayout';

const OLD: HomeSection[] = ['summary', 'brief', 'coach', 'live', 'myDay', 'week', 'tonight', 'dashboard'];

function savedBefore(sections: readonly HomeSection[], version?: unknown): string {
  const { homeLayoutVersion: _version, ...rest } = defaultUserData();
  return JSON.stringify({ ...rest, homeSections: sections, ...(version === undefined ? {} : { homeLayoutVersion: version }) });
}

function memoryStore(initial: string | null) {
  let value = initial;
  const setSetting = jest.fn(async (_key: string, next: string) => {
    value = next;
  });
  return { store: { getSetting: async (key: string) => (key === USER_DATA_KEY ? value : null), setSetting }, setSetting, read: () => value };
}

describe('the Today layout moves to the new order once', () => {
  it('moves a layout saved before the version existed', () => {
    const data = parseUserData(savedBefore(OLD));
    expect(data.homeSections).toEqual([...HOME_SECTIONS]);
    expect(data.homeLayoutVersion).toBe(HOME_LAYOUT_VERSION);
  });

  it('leaves another saved order alone apart from adding What stood out after the brief, with the version set', () => {
    const data = parseUserData(savedBefore(['week', 'summary', 'brief']));
    expect(data.homeSections).toEqual(['week', 'summary', 'brief', 'stoodOut']);
    expect(data.homeLayoutVersion).toBe(HOME_LAYOUT_VERSION);
  });

  it('keeps the old order when it is chosen after the move, on every later load', () => {
    const moved = parseUserData(savedBefore(OLD));
    const chosen = parseUserData(serializeUserData({ ...moved, homeSections: OLD }));
    expect(chosen.homeSections).toEqual(OLD);
    expect(parseUserData(serializeUserData(chosen)).homeSections).toEqual(OLD);
  });

  it('starts a fresh install on the new order and keeps the old one when chosen', () => {
    const fresh = parseUserData(null);
    expect(fresh.homeSections).toEqual([...HOME_SECTIONS]);
    expect(parseUserData(serializeUserData({ ...fresh, homeSections: OLD })).homeSections).toEqual(OLD);
  });

  it.each([['text', 'one'], ['zero', 0], ['negative', -1], ['fraction', 0.5], ['null', null]])('moves once when the version is damaged (%s)', (_name, version) => {
    const data = parseUserData(savedBefore(OLD, version));
    expect(data.homeSections).toEqual([...HOME_SECTIONS]);
    expect(parseUserData(serializeUserData({ ...data, homeSections: OLD })).homeSections).toEqual(OLD);
  });

  it('does not touch a layout written by a newer version', () => {
    const data = parseUserData(savedBefore(OLD, HOME_LAYOUT_VERSION + 4));
    expect(data.homeSections).toEqual(OLD);
    expect(data.homeLayoutVersion).toBe(HOME_LAYOUT_VERSION + 4);
  });
});

describe('the version is written at the first load', () => {
  it('writes the moved layout and its version, then never again', async () => {
    const { store, setSetting, read } = memoryStore(savedBefore(OLD));
    expect(await persistHomeLayoutVersion(store)).toBe(true);
    expect(JSON.parse(read() ?? '{}')).toMatchObject({ homeSections: [...HOME_SECTIONS], homeLayoutVersion: HOME_LAYOUT_VERSION });
    expect(await persistHomeLayoutVersion(store)).toBe(false);
    expect(setSetting).toHaveBeenCalledTimes(1);
  });

  it('writes nothing on a fresh install or over a record it cannot read', async () => {
    for (const raw of [null, '', '{"homeSections":', '[]']) {
      const { store, setSetting } = memoryStore(raw);
      expect(await persistHomeLayoutVersion(store)).toBe(false);
      expect(setSetting).not.toHaveBeenCalled();
    }
  });
});

describe('saved data that cannot be read', () => {
  it.each([['cut short', '{"name":"Test","journal":{"2026-01-0'], ['a list', '[1]'], ['text', '"x"']])('is set aside as it was when it is %s', async (_name, raw) => {
    const { store, setSetting } = memoryStore(raw);
    expect(await keepUnreadableUserData(store, raw)).toBe(true);
    expect(setSetting.mock.calls).toEqual([[UNREADABLE_USER_DATA_KEY, raw]]);
  });

  it.each([['nothing saved', null], ['an empty value', ''], ['a readable record', '{"name":"Test"}'], ['a record from a newer version', '{"homeLayoutVersion":99,"later":{}}']])('leaves %s alone', async (_name, raw) => {
    const { store, setSetting } = memoryStore(raw);
    expect(await keepUnreadableUserData(store, raw)).toBe(false);
    expect(setSetting).not.toHaveBeenCalled();
  });
});
