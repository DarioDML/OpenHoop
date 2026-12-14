import { isRecord, parseJson, type Json } from '@/lib/json';
import { parseReleases, pickUpdate, type Release, type ReleaseAsset } from '@/lib/updates/releases';
import { featureEnabled, type NetworkPrefs } from '@/net/features';
import { NetworkRefusedError, type GatedFetch } from '@/net/gate';

export const UPDATE_STATE_KEY = 'updates.state';
export const RELEASES_URL = 'https://api.github.com/repos/DarioDML/OpenHoop/releases?per_page=10';
export const CHECK_INTERVAL_MS = 86_400_000;
export const REQUEST_TIMEOUT_MS = 15_000;
const ANNOUNCED_KEPT = 20;

export interface UpdateState {
  lastCheckAt: number | null;
  available: Release | null;
  announced: string[];
}

export interface UpdateCheckDeps {
  request: GatedFetch;
  installed: string;
  now: number;
  state: UpdateState;
  force?: boolean;
}

export interface UpdateCheckResult {
  state: UpdateState;
  announce: Release | null;
  answered: boolean;
}

export function emptyUpdateState(): UpdateState {
  return { lastCheckAt: null, available: null, announced: [] };
}

function parseStoredAssets(value: Json | undefined): ReleaseAsset[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    isRecord(item) && typeof item.name === 'string' && typeof item.url === 'string' ? [{ name: item.name, url: item.url }] : [],
  );
}

function parseStoredRelease(value: Json | undefined): Release | null {
  if (!isRecord(value)) return null;
  const { version, tag, pageUrl, publishedAt, notes } = value;
  if (typeof version !== 'string' || typeof tag !== 'string' || typeof pageUrl !== 'string') return null;
  if (!pageUrl.startsWith('https://github.com/')) return null;
  return {
    version,
    tag,
    pageUrl,
    publishedAt: typeof publishedAt === 'string' ? publishedAt : '',
    notes: typeof notes === 'string' ? notes : '',
    assets: parseStoredAssets(value.assets),
  };
}

export function parseUpdateState(raw: string | null): UpdateState {
  const value = raw === null ? undefined : parseJson(raw);
  if (!isRecord(value)) return emptyUpdateState();
  const announced = Array.isArray(value.announced) ? value.announced.filter((v): v is string => typeof v === 'string') : [];
  return {
    lastCheckAt: typeof value.lastCheckAt === 'number' && Number.isFinite(value.lastCheckAt) ? value.lastCheckAt : null,
    available: parseStoredRelease(value.available),
    announced: announced.slice(-ANNOUNCED_KEPT),
  };
}

export function serializeUpdateState(state: UpdateState): string {
  return JSON.stringify(state);
}

export async function fetchReleases(request: GatedFetch, installed: string): Promise<Json | undefined | 'refused' | 'unreachable'> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await request('updates', RELEASES_URL, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': `OpenHoop/${installed}` },
      signal: abort.signal,
    });
    if (!response.ok) return undefined;
    return parseJson(await response.text());
  } catch (error) {
    return error instanceof NetworkRefusedError ? 'refused' : 'unreachable';
  } finally {
    clearTimeout(timer);
  }
}

export async function runUpdateCheck({ request, installed, now, state, force = false }: UpdateCheckDeps): Promise<UpdateCheckResult> {
  const unchanged: UpdateCheckResult = { state, announce: null, answered: false };
  if (!force && state.lastCheckAt !== null && now - state.lastCheckAt < CHECK_INTERVAL_MS) return unchanged;
  const body = await fetchReleases(request, installed);
  if (body === 'refused' || body === 'unreachable') return unchanged;
  if (!Array.isArray(body)) return { state: { ...state, lastCheckAt: now }, announce: null, answered: false };
  const available = pickUpdate(parseReleases(body), installed);
  const fresh = available !== null && !state.announced.includes(available.version);
  const announced = fresh ? [...state.announced, available.version].slice(-ANNOUNCED_KEPT) : state.announced;
  return { state: { lastCheckAt: now, available, announced }, announce: fresh ? available : null, answered: true };
}

export function updatesTurnedOn(before: NetworkPrefs, after: NetworkPrefs): boolean {
  return !featureEnabled(before, 'updates') && featureEnabled(after, 'updates');
}
