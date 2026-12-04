import type { Json } from '@/lib/json';
import { compareVersions, notesOf, parseReleases, parseSha256Sums, parseVersion, pickUpdate } from '@/lib/updates/releases';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'B'.repeat(64);

function gh(tag: string, extra: { [key: string]: Json } = {}): { [key: string]: Json } {
  return {
    tag_name: tag,
    draft: false,
    prerelease: true,
    html_url: `https://github.com/DarioDML/OpenHoop/releases/tag/${tag}`,
    published_at: '2026-12-10T10:00:00Z',
    body: '### New\n- something',
    assets: [
      { name: 'OpenHoop-android.apk', browser_download_url: `https://github.com/DarioDML/OpenHoop/releases/download/${tag}/OpenHoop-android.apk` },
      { name: 'SHA256SUMS.txt', browser_download_url: `https://github.com/DarioDML/OpenHoop/releases/download/${tag}/SHA256SUMS.txt` },
    ],
    ...extra,
  };
}

describe('parseVersion', () => {
  it('reads plain and v-prefixed versions', () => {
    expect(parseVersion('0.3.0')).toEqual([0, 3, 0]);
    expect(parseVersion('v1.20.3')).toEqual([1, 20, 3]);
  });

  it('rejects suffixes and junk', () => {
    expect(parseVersion('v0.4.0-rc1')).toBeNull();
    expect(parseVersion('0.4')).toBeNull();
    expect(parseVersion('latest')).toBeNull();
  });

  it('orders by major, minor, patch', () => {
    expect(compareVersions([0, 10, 0], [0, 9, 9])).toBeGreaterThan(0);
    expect(compareVersions([1, 0, 0], [1, 0, 0])).toBe(0);
    expect(compareVersions([0, 2, 1], [0, 3, 0])).toBeLessThan(0);
  });
});

describe('parseReleases', () => {
  it('returns nothing for input that is not a release list', () => {
    expect(parseReleases('<html>')).toEqual([]);
    expect(parseReleases({})).toEqual([]);
    expect(parseReleases(undefined)).toEqual([]);
    expect(parseReleases([{ tag_name: 5 }])).toEqual([]);
  });

  it('drops drafts, suffixed tags and pages off github.com', () => {
    const releases = parseReleases([
      gh('v0.3.0'),
      gh('v0.5.0', { draft: true }),
      gh('v0.4.0-rc1'),
      gh('v0.6.0', { html_url: 'https://evil.example/release' }),
    ]);
    expect(releases.map((r) => r.version)).toEqual(['0.3.0']);
  });

  it('keeps the assets and cuts the notes at the install marker', () => {
    const [release] = parseReleases([gh('v0.3.0', { body: '### New\n- a\n<!-- install -->\nHow to install' })]);
    expect(release?.notes).toBe('### New\n- a');
    expect(release?.assets.map((a) => a.name)).toEqual(['OpenHoop-android.apk', 'SHA256SUMS.txt']);
    expect(release?.pageUrl).toBe('https://github.com/DarioDML/OpenHoop/releases/tag/v0.3.0');
  });

  it('treats a missing body as empty notes', () => {
    const [release] = parseReleases([gh('v0.3.0', { body: null })]);
    expect(release?.notes).toBe('');
  });
});

describe('pickUpdate', () => {
  const releases = parseReleases([gh('v0.2.0'), gh('v0.3.0'), gh('v0.4.0-rc1'), gh('v0.5.0', { draft: true })]);

  it('picks the newest eligible release above the installed version, pre-releases included', () => {
    expect(pickUpdate(releases, '0.2.0')?.version).toBe('0.3.0');
  });

  it('offers nothing when the installed version is the newest', () => {
    expect(pickUpdate(parseReleases([gh('v0.2.0')]), '0.2.0')).toBeNull();
  });

  it('offers nothing when the installed version is ahead of every release', () => {
    expect(pickUpdate(parseReleases([gh('v0.2.0')]), '0.3.0')).toBeNull();
  });

  it('offers nothing when the installed version cannot be read', () => {
    expect(pickUpdate(releases, 'dev')).toBeNull();
  });
});

describe('notesOf', () => {
  it('keeps the text before the marker', () => {
    expect(notesOf('### New\n- a\n<!-- install -->\nHow to install')).toBe('### New\n- a');
  });

  it('keeps the whole body without a marker', () => {
    expect(notesOf('### New\n- a')).toBe('### New\n- a');
  });
});

describe('parseSha256Sums', () => {
  const sums = `${HASH_A}  OpenHoop-android.apk\n${HASH_B}  OpenHoop-ios-unsigned.ipa\n`;

  it('finds the hash of the named file in lowercase', () => {
    expect(parseSha256Sums(sums, 'OpenHoop-android.apk')).toBe(HASH_A);
    expect(parseSha256Sums(sums, 'OpenHoop-ios-unsigned.ipa')).toBe(HASH_B.toLowerCase());
  });

  it('accepts the binary-mode star before the name', () => {
    expect(parseSha256Sums(`${HASH_A} *OpenHoop-android.apk`, 'OpenHoop-android.apk')).toBe(HASH_A);
  });

  it('returns null for a missing name or a malformed line', () => {
    expect(parseSha256Sums(sums, 'other.apk')).toBeNull();
    expect(parseSha256Sums('abc  OpenHoop-android.apk', 'OpenHoop-android.apk')).toBeNull();
  });
});
