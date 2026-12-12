import { CHECK_INTERVAL_MS, RELEASES_URL, REQUEST_TIMEOUT_MS, updatesTurnedOn, emptyUpdateState, parseUpdateState, runUpdateCheck, serializeUpdateState, type UpdateState } from '@/data/updateCheck';
import type { Json } from '@/lib/json';
import { NetworkRefusedError, type GatedFetch } from '@/net/gate';

const NOW = Date.UTC(2026, 11, 10, 9, 0, 0);

function release(tag: string): Json {
  return {
    tag_name: tag,
    draft: false,
    prerelease: true,
    html_url: `https://github.com/DarioDML/OpenHoop/releases/tag/${tag}`,
    published_at: '2026-12-09T10:00:00Z',
    body: '### New\n- something',
    assets: [],
  };
}

function respond(status: number, body: string): GatedFetch {
  return jest.fn(async () => new Response(body, { status }));
}

function fetchOf(json: Json): GatedFetch {
  return respond(200, JSON.stringify(json));
}

describe('runUpdateCheck', () => {
  it('does not ask again within a day of the last check', async () => {
    const fetch = fetchOf([release('v0.3.0')]);
    const state: UpdateState = { ...emptyUpdateState(), lastCheckAt: NOW - CHECK_INTERVAL_MS + 60_000 };
    const result = await runUpdateCheck({ request: fetch, installed: '0.2.0', now: NOW, state });
    expect(fetch).not.toHaveBeenCalled();
    expect(result).toEqual({ state, announce: null, answered: false });
  });

  it('asks again within a day when the user asks for it', async () => {
    const fetch = fetchOf([release('v0.3.0')]);
    const state: UpdateState = { ...emptyUpdateState(), lastCheckAt: NOW - 60_000 };
    const result = await runUpdateCheck({ request: fetch, installed: '0.2.0', now: NOW, state, force: true });
    expect(result.state.available?.version).toBe('0.3.0');
    expect(result.state.lastCheckAt).toBe(NOW);
    expect(result.answered).toBe(true);
  });

  it('asks the release list through the updates feature', async () => {
    const fetch = fetchOf([]);
    await runUpdateCheck({ request: fetch, installed: '0.2.0', now: NOW, state: emptyUpdateState() });
    expect(fetch).toHaveBeenCalledWith('updates', RELEASES_URL, expect.objectContaining({ method: 'GET' }));
    expect(RELEASES_URL).toBe('https://api.github.com/repos/DarioDML/OpenHoop/releases?per_page=10');
  });

  it('stores and announces a newer version once', async () => {
    const fetch = fetchOf([release('v0.3.0'), release('v0.2.0')]);
    const first = await runUpdateCheck({ request: fetch, installed: '0.2.0', now: NOW, state: emptyUpdateState() });
    expect(first.announce?.version).toBe('0.3.0');
    expect(first.state.available?.version).toBe('0.3.0');
    expect(first.state.announced).toEqual(['0.3.0']);
    expect(first.state.lastCheckAt).toBe(NOW);

    const second = await runUpdateCheck({ request: fetch, installed: '0.2.0', now: NOW + CHECK_INTERVAL_MS, state: first.state });
    expect(second.announce).toBeNull();
    expect(second.state.available?.version).toBe('0.3.0');
  });

  it('changes nothing when the gate refuses, so switching the feature on checks at once', async () => {
    const fetch: GatedFetch = jest.fn(async () => {
      throw new NetworkRefusedError('feature-off');
    });
    const state: UpdateState = { lastCheckAt: NOW - 2 * CHECK_INTERVAL_MS, available: null, announced: ['0.1.5'] };
    expect(await runUpdateCheck({ request: fetch, installed: '0.2.0', now: NOW, state })).toEqual({ state, announce: null, answered: false });
  });

  it('keeps the stored update when the gate refuses', async () => {
    const found = await runUpdateCheck({ request: fetchOf([release('v0.3.0')]), installed: '0.2.0', now: NOW, state: emptyUpdateState() });
    const fetch: GatedFetch = jest.fn(async () => {
      throw new NetworkRefusedError('network-off');
    });
    const later = await runUpdateCheck({ request: fetch, installed: '0.2.0', now: NOW + 2 * CHECK_INTERVAL_MS, state: found.state });
    expect(later.state.available?.version).toBe('0.3.0');
    expect(later.announce).toBeNull();
  });

  it('retries at the next chance after a dropped connection', async () => {
    const fetch: GatedFetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    const state = emptyUpdateState();
    expect(await runUpdateCheck({ request: fetch, installed: '0.2.0', now: NOW, state })).toEqual({ state, announce: null, answered: false });
  });

  it('gives up on a stalled connection after the timeout, so later checks are not stuck', async () => {
    jest.useFakeTimers();
    try {
      const request: GatedFetch = jest.fn(
        (_feature, _url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      );
      const state = emptyUpdateState();
      const pending = runUpdateCheck({ request, installed: '0.2.0', now: NOW, state });
      await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
      await expect(pending).resolves.toEqual({ state, announce: null, answered: false });
      expect(REQUEST_TIMEOUT_MS).toBe(15_000);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ['a rate limit', 403, '{"message":"API rate limit exceeded"}'],
    ['a server error', 502, 'Bad gateway'],
    ['an HTML page', 200, '<html>maintenance</html>'],
  ])('waits a day after %s without announcing anything', async (_label, status, body) => {
    const before: UpdateState = { lastCheckAt: null, available: null, announced: [] };
    const result = await runUpdateCheck({ request: respond(status, body), installed: '0.2.0', now: NOW, state: before });
    expect(result.announce).toBeNull();
    expect(result.state).toEqual({ ...before, lastCheckAt: NOW });
  });

  it('clears the stored update once the installed version caught up', async () => {
    const found = await runUpdateCheck({ request: fetchOf([release('v0.3.0')]), installed: '0.2.0', now: NOW, state: emptyUpdateState() });
    const after = await runUpdateCheck({ request: fetchOf([release('v0.3.0')]), installed: '0.3.0', now: NOW + CHECK_INTERVAL_MS, state: found.state });
    expect(after.state.available).toBeNull();
    expect(after.announce).toBeNull();
  });

  it('remembers at most the 20 newest announced versions', async () => {
    const announced = Array.from({ length: 20 }, (_, i) => `0.1.${i}`);
    const result = await runUpdateCheck({ request: fetchOf([release('v0.3.0')]), installed: '0.2.0', now: NOW, state: { lastCheckAt: null, available: null, announced } });
    expect(result.state.announced).toHaveLength(20);
    expect(result.state.announced.at(-1)).toBe('0.3.0');
    expect(result.state.announced).not.toContain('0.1.0');
  });
});

describe('update state storage', () => {
  it('survives a round trip', async () => {
    const { state } = await runUpdateCheck({ request: fetchOf([release('v0.3.0')]), installed: '0.2.0', now: NOW, state: emptyUpdateState() });
    expect(parseUpdateState(serializeUpdateState(state))).toEqual(state);
  });

  it('falls back to empty for missing or broken values', () => {
    expect(parseUpdateState(null)).toEqual(emptyUpdateState());
    expect(parseUpdateState('not json')).toEqual(emptyUpdateState());
    expect(parseUpdateState('{"lastCheckAt":"x","available":{"version":1},"announced":[1,"0.3.0"]}')).toEqual({ lastCheckAt: null, available: null, announced: ['0.3.0'] });
  });
});

describe('updatesTurnedOn', () => {
  const off = { coach: false, maps: false, labs: false, strava: false, updates: false };
  it('is true only when the updates feature goes from off to on', () => {
    expect(updatesTurnedOn({ enabled: false, features: off }, { enabled: true, features: { ...off, updates: true } })).toBe(true);
    expect(updatesTurnedOn({ enabled: true, features: off }, { enabled: true, features: { ...off, updates: true } })).toBe(true);
    expect(updatesTurnedOn({ enabled: true, features: { ...off, updates: true } }, { enabled: true, features: { ...off, updates: true } })).toBe(false);
    expect(updatesTurnedOn({ enabled: true, features: { ...off, updates: true } }, { enabled: false, features: { ...off, updates: true } })).toBe(false);
  });
});
