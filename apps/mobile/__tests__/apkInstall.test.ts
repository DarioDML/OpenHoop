import { APK_NAME, SUMS_NAME, installUpdate, updateRoute, type InstallDeps } from '@/data/apkInstall';
import type { Release } from '@/lib/updates/releases';

const GOOD = 'c'.repeat(64);
const BASE = 'https://github.com/DarioDML/OpenHoop/releases/download/v0.3.0';

function release(assets: string[] = [APK_NAME, SUMS_NAME]): Release {
  return {
    version: '0.3.0',
    tag: 'v0.3.0',
    pageUrl: 'https://github.com/DarioDML/OpenHoop/releases/tag/v0.3.0',
    publishedAt: '2026-12-09T10:00:00Z',
    notes: '',
    assets: assets.map((name) => ({ name, url: `${BASE}/${name}` })),
  };
}

function deps(overrides: Partial<InstallDeps> = {}): InstallDeps & { removed: string[]; opened: string[] } {
  const removed: string[] = [];
  const opened: string[] = [];
  return {
    removed,
    opened,
    allowed: () => true,
    download: async (url) => (url.endsWith(APK_NAME) ? 'file:///cache/updates/OpenHoop-android.apk' : 'file:///cache/updates/SHA256SUMS.txt'),
    readText: async () => `${GOOD}  ${APK_NAME}\n${'d'.repeat(64)}  OpenHoop-ios-unsigned.ipa\n`,
    sha256: async () => GOOD,
    ownIdentity: () => ({ packageName: 'app.openhoop', certificates: ['aa'] }),
    inspect: async () => ({ packageName: 'app.openhoop', certificates: ['aa'] }),
    remove: async (uri) => {
      removed.push(uri);
    },
    openInstaller: async (uri) => {
      opened.push(uri);
    },
    ...overrides,
  };
}

describe('updateRoute', () => {
  it('installs in the app only on an Android release build with both files', () => {
    expect(updateRoute(release(), 'android', true)).toBe('install');
    expect(updateRoute(release(), 'ios', true)).toBe('releasePage');
    expect(updateRoute(release(), 'android', false)).toBe('releasePage');
    expect(updateRoute(release([SUMS_NAME]), 'android', true)).toBe('releasePage');
    expect(updateRoute(release([APK_NAME]), 'android', true)).toBe('releasePage');
  });
});

describe('installUpdate', () => {
  it('downloads, checks the hash and opens the installer', async () => {
    const d = deps();
    const progress: number[] = [];
    expect(await installUpdate(release(), d, (f) => progress.push(f))).toEqual({ ok: true });
    expect(d.opened).toEqual(['file:///cache/updates/OpenHoop-android.apk']);
    expect(d.removed).toEqual(['file:///cache/updates/SHA256SUMS.txt']);
  });

  it.each([
    ['another signer', { packageName: 'app.openhoop', certificates: ['bb'] }],
    ['an extra signer', { packageName: 'app.openhoop', certificates: ['aa', 'bb'] }],
    ['no signer', { packageName: 'app.openhoop', certificates: [] }],
    ['another package', { packageName: 'app.other', certificates: ['aa'] }],
    ['no readable package', null],
  ])('deletes a download with %s and never opens the installer', async (_, identity) => {
    const d = deps({ inspect: async () => identity });
    expect(await installUpdate(release(), d, () => undefined)).toEqual({ ok: false, reason: 'not-ours' });
    expect(d.opened).toEqual([]);
    expect(d.removed).toContain('file:///cache/updates/OpenHoop-android.apk');
  });

  it('installs nothing when the app cannot read its own signer', async () => {
    const d = deps({ ownIdentity: () => null });
    expect(await installUpdate(release(), d, () => undefined)).toEqual({ ok: false, reason: 'not-ours' });
    expect(d.opened).toEqual([]);
  });

  it('compares hashes without caring about case', async () => {
    const d = deps({ sha256: async () => GOOD.toUpperCase() });
    expect(await installUpdate(release(), d, () => undefined)).toEqual({ ok: true });
  });

  it('downloads nothing while the updates feature is off', async () => {
    const download = jest.fn<Promise<string>, [string, (f: number) => void]>();
    const d = deps({ allowed: () => false, download });
    expect(await installUpdate(release(), d, () => undefined)).toEqual({ ok: false, reason: 'network-off' });
    expect(download).not.toHaveBeenCalled();
  });

  it('deletes a file whose hash differs and never installs it', async () => {
    const d = deps({ sha256: async () => 'e'.repeat(64) });
    expect(await installUpdate(release(), d, () => undefined)).toEqual({ ok: false, reason: 'hash-mismatch' });
    expect(d.removed).toContain('file:///cache/updates/OpenHoop-android.apk');
    expect(d.opened).toEqual([]);
  });

  it('treats a checksum file without the APK line as a mismatch', async () => {
    const d = deps({ readText: async () => `${GOOD}  other.apk\n` });
    expect(await installUpdate(release(), d, () => undefined)).toEqual({ ok: false, reason: 'hash-mismatch' });
    expect(d.opened).toEqual([]);
  });

  it('reports a failed download and leaves nothing behind', async () => {
    const d = deps({
      download: async (url) => {
        if (url.endsWith(APK_NAME)) throw new Error('UnableToDownload: 404');
        return 'file:///cache/updates/SHA256SUMS.txt';
      },
    });
    expect(await installUpdate(release(), d, () => undefined)).toEqual({ ok: false, reason: 'download-failed' });
    expect(d.opened).toEqual([]);
  });

  it('reports a cut-off download as a mismatch', async () => {
    const d = deps({ sha256: async () => '0'.repeat(64) });
    expect(await installUpdate(release(), d, () => undefined)).toEqual({ ok: false, reason: 'hash-mismatch' });
  });

  it('reports an installer that would not open', async () => {
    const d = deps({
      openInstaller: async () => {
        throw new Error('No activity found');
      },
    });
    expect(await installUpdate(release(), d, () => undefined)).toEqual({ ok: false, reason: 'install-failed' });
  });

  it('refuses a release without the files', async () => {
    expect(await installUpdate(release([]), deps(), () => undefined)).toEqual({ ok: false, reason: 'download-failed' });
  });
});

describe('one install at a time', () => {
  it('shares a running install and how far it is, instead of downloading twice', async () => {
    let halfway: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      halfway = resolve;
    });
    let release1: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release1 = resolve;
    });
    const downloads: string[] = [];
    const d = deps({
      download: async (url, onProgress) => {
        downloads.push(url);
        if (url.endsWith(APK_NAME)) {
          onProgress(0.4);
          halfway();
          await gate;
          onProgress(1);
        }
        return url.endsWith(APK_NAME) ? 'file:///cache/updates/OpenHoop-android.apk' : 'file:///cache/updates/SHA256SUMS.txt';
      },
    });
    const seen: number[] = [];
    const first = installUpdate(release(), d, () => undefined);
    await started;
    const second = installUpdate(release(), d, (fraction) => seen.push(fraction));
    expect(seen).toEqual([0.4]);
    release1();
    expect(await first).toEqual({ ok: true });
    expect(await second).toEqual({ ok: true });
    expect(seen).toEqual([0.4, 1]);
    expect(downloads.filter((url) => url.endsWith(APK_NAME))).toHaveLength(1);
    expect(d.opened).toHaveLength(1);
  });
});
