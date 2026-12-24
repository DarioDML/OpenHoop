import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { APK_NAME, SUMS_NAME, installUpdate, type InstallDeps } from '@/data/apkInstall';
import { ADD_ONS, BUZZ, addOnState, afterChange, installAddOn, type AddOnState } from '@/data/addOns';
import { defaultUserData, type UserData } from '@/data/userData';
import type { AddOnStatus } from '@/lib/addOnsNative';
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

const RELEASES = [release('9.2.0', [APK_NAME, BUZZ.apkName, SUMS_NAME]), release('9.1.0', [APK_NAME, BUZZ.apkName, SUMS_NAME]), release('9.0.0', [APK_NAME, SUMS_NAME])];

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
    readText: async () => `${APP}  ${APK_NAME}\n${GOOD}  ${BUZZ.apkName}\n`,
    sha256: async (uri) => (uri.endsWith(BUZZ.apkName) ? GOOD : APP),
    ownIdentity: () => ({ packageName: 'app.openhoop', certificates: ['aa'] }),
    inspect: async (uri) => ({ packageName: uri.endsWith(BUZZ.apkName) ? BUZZ.packageName : 'app.openhoop', certificates: ['aa'] }),
    remove: async (uri) => void removed.push(uri),
    openInstaller: async (uri) => void opened.push(uri),
    ...overrides,
  };
  return { all, downloaded, opened, removed };
}

const quiet = (): void => undefined;

describe('addOnState', () => {
  const ready: AddOnStatus = { installed: true, versionCode: BUZZ.versionCode, versionName: '1.0', sameKey: true, notificationAccess: true };

  it('names what the wearer still has to do', () => {
    expect(addOnState(BUZZ, { ...ready, installed: false })).toBe('missing');
    expect(addOnState(BUZZ, { ...ready, sameKey: false })).toBe('other-key');
    expect(addOnState(BUZZ, { ...ready, sameKey: false, versionCode: BUZZ.versionCode - 1 })).toBe('other-key');
    expect(addOnState(BUZZ, { ...ready, versionCode: BUZZ.versionCode - 1 })).toBe('outdated');
    expect(addOnState(BUZZ, { ...ready, notificationAccess: false })).toBe('no-access');
    expect(addOnState(BUZZ, ready)).toBe('ready');
    expect(addOnState(BUZZ, { ...ready, versionCode: BUZZ.versionCode + 1 })).toBe('ready');
  });

  it('asks no notification access for an add-on that needs none', () => {
    expect(addOnState({ ...BUZZ, listener: null }, { ...ready, notificationAccess: false })).toBe('ready');
  });
});

describe('the list', () => {
  const root = join(__dirname, '..');

  it('has each add-on once', () => {
    expect(new Set(ADD_ONS.map((addOn) => addOn.packageName)).size).toBe(ADD_ONS.length);
    expect(new Set(ADD_ONS.map((addOn) => addOn.apkName)).size).toBe(ADD_ONS.length);
  });

  it('expects the add-on that is built with this app', () => {
    const gradle = readFileSync(join(root, 'buzz-addon', 'build.gradle'), 'utf8');
    expect(gradle).toMatch(new RegExp(`versionCode ${BUZZ.versionCode}\\b`));
    expect(gradle).toContain(`applicationId "${BUZZ.packageName}"`);
  });

  it('may look up every add-on on Android 11 and later', () => {
    const manifest = readFileSync(join(root, 'modules', 'add-ons', 'android', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
    for (const addOn of ADD_ONS) expect(manifest).toContain(`<package android:name="${addOn.packageName}" />`);
  });

  it('has a release file for every add-on', () => {
    const workflow = readFileSync(join(root, '..', '..', '.github', 'workflows', 'apps.yml'), 'utf8');
    for (const addOn of ADD_ONS) expect(workflow).toContain(`dist/${addOn.apkName}`);
  });
});

describe('afterChange', () => {
  const userData = (on: boolean): UserData => {
    const data = defaultUserData();
    return { ...data, phoneBuzz: { ...data.phoneBuzz, on, calls: false, apps: ['com.example.mail'] } };
  };
  const change = (before: AddOnState, after: AddOnState, on: boolean, wanted = false) => afterChange(BUZZ, before, after, userData(on), wanted);
  const saves = (on: boolean) => ({ phoneBuzz: userData(on).phoneBuzz });

  it('switches the feature off when the add-on is removed and keeps the choices', () => {
    expect(change('ready', 'missing', true)).toEqual(saves(false));
    expect(change('no-access', 'missing', true)).toEqual(saves(false));
    expect(change('outdated', 'missing', true)).toEqual(saves(false));
  });

  it('leaves the feature on when a copy from someone else makes room for ours', () => {
    expect(change('other-key', 'missing', true)).toBeNull();
  });

  it('changes nothing when nothing changed or the feature was off', () => {
    expect(change('ready', 'ready', true)).toBeNull();
    expect(change('ready', 'missing', false)).toBeNull();
  });

  it('switches the feature on when the wearer installed the add-on here', () => {
    expect(change('missing', 'no-access', false, true)).toEqual(saves(true));
    expect(change('missing', 'no-access', false, false)).toBeNull();
    expect(change('outdated', 'ready', false, false)).toBeNull();
  });

  it('hands the settings over again once the add-on can be reached', () => {
    expect(change('outdated', 'ready', true)).toEqual(saves(true));
    expect(change('no-access', 'ready', true)).toEqual(saves(true));
    expect(change('missing', 'other-key', true)).toBeNull();
  });
});

describe('installAddOn', () => {
  it('takes the add-on from the release of the installed app, not the newest', async () => {
    const d = deps();
    expect(await installAddOn(BUZZ, '9.1.0', answering(RELEASES), d.all, quiet)).toEqual({ ok: true });
    expect(d.downloaded).toEqual([`${BASE}/v9.1.0/${SUMS_NAME}`, `${BASE}/v9.1.0/${BUZZ.apkName}`]);
    expect(d.opened).toEqual([`file:///${BUZZ.apkName}`]);
  });

  it.each(['9.0.0', '8.0.0'])('says the download failed when release %s has no add-on', async (version) => {
    const d = deps();
    expect(await installAddOn(BUZZ, version, answering(RELEASES), d.all, quiet)).toEqual({ ok: false, reason: 'download-failed' });
    expect(d.opened).toEqual([]);
  });

  it('never opens a file with another checksum', async () => {
    const d = deps({ sha256: async () => APP });
    expect(await installAddOn(BUZZ, '9.1.0', answering(RELEASES), d.all, quiet)).toEqual({ ok: false, reason: 'hash-mismatch' });
    expect(d.removed).toContain(`file:///${BUZZ.apkName}`);
    expect(d.opened).toEqual([]);
  });

  it('says so when network features are off', async () => {
    const refused: GatedFetch = async () => {
      throw new NetworkRefusedError('feature-off');
    };
    expect(await installAddOn(BUZZ, '9.1.0', refused, deps().all, quiet)).toEqual({ ok: false, reason: 'network-off' });
  });

  it('says the download failed when GitHub cannot be reached', async () => {
    const broken: GatedFetch = async () => {
      throw new TypeError('Network request failed');
    };
    expect(await installAddOn(BUZZ, '9.1.0', broken, deps().all, quiet)).toEqual({ ok: false, reason: 'download-failed' });
  });

  it('refuses a download signed by someone else and deletes it', async () => {
    const d = deps({ inspect: async () => ({ packageName: BUZZ.packageName, certificates: ['bb'] }) });
    expect(await installAddOn(BUZZ, '9.1.0', answering(RELEASES), d.all, quiet)).toEqual({ ok: false, reason: 'not-ours' });
    expect(d.opened).toEqual([]);
    expect(d.removed).toContain(`file:///${BUZZ.apkName}`);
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
    expect(await installAddOn(BUZZ, '9.1.0', answering(RELEASES), addOn.all, quiet)).toEqual({ ok: true });
    expect(addOn.opened).toEqual([`file:///${BUZZ.apkName}`]);
    finishApp();
    expect(await update).toEqual({ ok: true });
  });
});
