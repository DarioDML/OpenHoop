import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { APK_NAME, SUMS_NAME, installUpdate, type InstallDeps } from '@/data/apkInstall';
import { BUZZ_APK_NAME, BUZZ_VERSION_CODE, addOnState, installAddOn } from '@/data/phoneBuzzInstall';
import type { Json } from '@/lib/json';
import { NetworkRefusedError, type GatedFetch } from '@/net/gate';

const GOOD = 'a'.repeat(64);
const APP = 'b'.repeat(64);
const BASE = 'https://github.com/DarioDML/OpenHoop/releases/download';

function release(version: string, assets: string[]): Json {
  return {
    tag_name: `v${version}`,
    html_url: `https://github.com/DarioDML/OpenHoop/releases/tag/v${version}`,
    published_at: '2027-01-02T10:00:00Z',
    body: '',
    assets: assets.map((name) => ({ name, browser_download_url: `${BASE}/v${version}/${name}` })),
  };
}

const RELEASES = [release('9.2.0', [APK_NAME, BUZZ_APK_NAME, SUMS_NAME]), release('9.1.0', [APK_NAME, BUZZ_APK_NAME, SUMS_NAME]), release('9.0.0', [APK_NAME, SUMS_NAME])];

function answering(body: Json): GatedFetch {
  return async () => new Response(JSON.stringify(body), { status: 200 });
}

function deps(overrides: Partial<InstallDeps> = {}) {
  const downloaded: string[] = [];
  const opened: string[] = [];
  const removed: string[] = [];
  const all: InstallDeps = {
    allowed: () => true,
    download: async (url) => {
      downloaded.push(url);
      return `file:///${url.slice(url.lastIndexOf('/') + 1)}`;
    },
    readText: async () => `${APP}  ${APK_NAME}\n${GOOD}  ${BUZZ_APK_NAME}\n`,
    sha256: async (uri) => (uri.endsWith(BUZZ_APK_NAME) ? GOOD : APP),
    remove: async (uri) => void removed.push(uri),
    openInstaller: async (uri) => void opened.push(uri),
    ...overrides,
  };
  return { all, downloaded, opened, removed };
}

const quiet = (): void => undefined;

describe('addOnState', () => {
  const ready = { installed: true, versionCode: BUZZ_VERSION_CODE, sameKey: true, access: true };

  it('names what the wearer still has to do', () => {
    expect(addOnState({ ...ready, installed: false })).toBe('missing');
    expect(addOnState({ ...ready, sameKey: false })).toBe('other-key');
    expect(addOnState({ ...ready, versionCode: BUZZ_VERSION_CODE - 1 })).toBe('outdated');
    expect(addOnState({ ...ready, access: false })).toBe('no-access');
    expect(addOnState(ready)).toBe('ready');
    expect(addOnState({ ...ready, versionCode: BUZZ_VERSION_CODE + 1 })).toBe('ready');
  });

  it('expects the version the add-on is built with', () => {
    const gradle = readFileSync(join(__dirname, '..', 'buzz-addon', 'build.gradle'), 'utf8');
    expect(gradle).toMatch(new RegExp(`versionCode ${BUZZ_VERSION_CODE}\\b`));
  });
});

describe('installAddOn', () => {
  it('takes the add-on from the release of the installed app, not the newest', async () => {
    const d = deps();
    expect(await installAddOn('9.1.0', answering(RELEASES), d.all, quiet)).toEqual({ ok: true });
    expect(d.downloaded).toEqual([`${BASE}/v9.1.0/${SUMS_NAME}`, `${BASE}/v9.1.0/${BUZZ_APK_NAME}`]);
    expect(d.opened).toEqual([`file:///${BUZZ_APK_NAME}`]);
  });

  it.each(['9.0.0', '8.0.0'])('says the download failed when release %s has no add-on', async (version) => {
    const d = deps();
    expect(await installAddOn(version, answering(RELEASES), d.all, quiet)).toEqual({ ok: false, reason: 'download-failed' });
    expect(d.opened).toEqual([]);
  });

  it('never opens a file with another checksum', async () => {
    const d = deps({ sha256: async () => APP });
    expect(await installAddOn('9.1.0', answering(RELEASES), d.all, quiet)).toEqual({ ok: false, reason: 'hash-mismatch' });
    expect(d.removed).toContain(`file:///${BUZZ_APK_NAME}`);
    expect(d.opened).toEqual([]);
  });

  it('says so when network features are off', async () => {
    const refused: GatedFetch = async () => {
      throw new NetworkRefusedError('feature-off');
    };
    expect(await installAddOn('9.1.0', refused, deps().all, quiet)).toEqual({ ok: false, reason: 'network-off' });
  });

  it('says the download failed when GitHub cannot be reached', async () => {
    const broken: GatedFetch = async () => {
      throw new TypeError('Network request failed');
    };
    expect(await installAddOn('9.1.0', broken, deps().all, quiet)).toEqual({ ok: false, reason: 'download-failed' });
  });

  it('does not answer with the result of an app update that is running', async () => {
    let finishApp = (): void => undefined;
    const waiting = new Promise<void>((resolve) => {
      finishApp = resolve;
    });
    const app = deps({ openInstaller: () => waiting });
    const addOn = deps();
    const appRelease = { version: '9.2.0', tag: 'v9.2.0', pageUrl: '', publishedAt: '', notes: '', assets: [APK_NAME, SUMS_NAME].map((name) => ({ name, url: `${BASE}/v9.2.0/${name}` })) };
    const update = installUpdate(appRelease, app.all, quiet);
    expect(await installAddOn('9.1.0', answering(RELEASES), addOn.all, quiet)).toEqual({ ok: true });
    expect(addOn.opened).toEqual([`file:///${BUZZ_APK_NAME}`]);
    finishApp();
    expect(await update).toEqual({ ok: true });
  });
});
