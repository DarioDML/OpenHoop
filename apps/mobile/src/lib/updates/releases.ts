import { isRecord, type Json } from '@/lib/json';

export type Version = readonly [number, number, number];

export interface ReleaseAsset {
  name: string;
  url: string;
}

export interface Release {
  version: string;
  tag: string;
  pageUrl: string;
  publishedAt: string;
  notes: string;
  assets: ReleaseAsset[];
}

export const NOTES_MARKER = '<!-- install -->';

const VERSION = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
const SUM_LINE = /^([0-9a-fA-F]{64}) [ *](.+)$/;

export function parseVersion(text: string): Version | null {
  const match = VERSION.exec(text.trim());
  if (match === null) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareVersions(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export function notesOf(body: string): string {
  const at = body.indexOf(NOTES_MARKER);
  return (at === -1 ? body : body.slice(0, at)).trim();
}

function parseAssets(value: Json | undefined): ReleaseAsset[] {
  if (!Array.isArray(value)) return [];
  const assets: ReleaseAsset[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const { name, browser_download_url: url } = item;
    if (typeof name === 'string' && typeof url === 'string' && url.startsWith('https://')) assets.push({ name, url });
  }
  return assets;
}

function parseRelease(value: Json): Release | null {
  if (!isRecord(value) || value.draft === true) return null;
  const { tag_name: tag, html_url: pageUrl, published_at: publishedAt, body } = value;
  if (typeof tag !== 'string' || typeof pageUrl !== 'string') return null;
  const version = parseVersion(tag);
  if (version === null || !pageUrl.startsWith('https://github.com/')) return null;
  return {
    version: version.join('.'),
    tag,
    pageUrl,
    publishedAt: typeof publishedAt === 'string' ? publishedAt : '',
    notes: typeof body === 'string' ? notesOf(body) : '',
    assets: parseAssets(value.assets),
  };
}

export function parseReleases(json: Json | undefined): Release[] {
  if (!Array.isArray(json)) return [];
  return json.map(parseRelease).filter((release): release is Release => release !== null);
}

export function pickUpdate(releases: readonly Release[], installed: string): Release | null {
  const current = parseVersion(installed);
  if (current === null) return null;
  let best: { release: Release; version: Version } | null = null;
  for (const release of releases) {
    const version = parseVersion(release.version);
    if (version === null || compareVersions(version, current) <= 0) continue;
    if (best === null || compareVersions(version, best.version) > 0) best = { release, version };
  }
  return best?.release ?? null;
}

export function parseSha256Sums(text: string, fileName: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const match = SUM_LINE.exec(line.trim());
    if (match !== null && match[2] === fileName) return (match[1] ?? '').toLowerCase();
  }
  return null;
}
