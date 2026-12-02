import { storageProblemOf } from '../storageProblem';

export const FIRST_DATABASE = 'openhoop.db';
export const STAGING_DATABASE = 'openhoop-staging.db';

const RESTORED = /^openhoop-r([1-9]\d{0,5})\.db$/;
export const SIDE_FILES = ['-wal', '-shm', '-journal'] as const;

export interface DatabaseFolder {
  names(): string[];
  remove(name: string): void;
  /** Fails when the new name is taken. */
  rename(from: string, to: string): void;
}

export function generationOf(name: string): number | null {
  if (name === FIRST_DATABASE) return 0;
  const match = RESTORED.exec(name);
  return match === null ? null : Number(match[1]);
}

export function newestFirst(names: readonly string[]): string[] {
  return names
    .map((name) => ({ name, generation: generationOf(name) }))
    .filter((item): item is { name: string; generation: number } => item.generation !== null)
    .sort((a, b) => b.generation - a.generation)
    .map((item) => item.name);
}

export function nextDatabase(names: readonly string[]): string {
  const newest = newestFirst(names)[0];
  return `openhoop-r${(newest === undefined ? 0 : (generationOf(newest) ?? 0)) + 1}.db`;
}

function filesOf(name: string): string[] {
  return [name, ...SIDE_FILES.map((suffix) => `${name}${suffix}`)];
}

function removeDatabase(folder: DatabaseFolder, name: string): void {
  const present = new Set(folder.names());
  for (const file of filesOf(name)) if (present.has(file)) folder.remove(file);
}

export function removeStaging(folder: DatabaseFolder): void {
  removeDatabase(folder, STAGING_DATABASE);
}

function removeQuietly(folder: DatabaseFolder, names: readonly string[]): void {
  for (const name of names) {
    try {
      removeDatabase(folder, name);
    } catch {
      continue;
    }
  }
}

function generationsBy(folder: DatabaseFolder, inUse: string, keep: (generation: number, inUseGeneration: number) => boolean): string[] {
  const current = generationOf(inUse) ?? 0;
  return newestFirst(folder.names()).filter((name) => name !== inUse && keep(generationOf(name) ?? 0, current));
}

/**
 * Removes the generations older than the one in use, and the staging file unless a restore is building it. A file that
 * cannot be removed now is removed on the next start. Protected names are waiting to be kept aside and stay.
 */
export function removeOlder(folder: DatabaseFolder, inUse: string, withStaging: boolean, protect: readonly string[] = []): void {
  const older = generationsBy(folder, inUse, (generation, current) => generation < current).filter((name) => !protect.includes(name));
  removeQuietly(folder, [...(withStaging ? [STAGING_DATABASE] : []), ...older]);
}

/** Only for a restored database that failed to open twice the same way, or that the wearer gave up on. */
export function removeNewer(folder: DatabaseFolder, inUse: string): void {
  removeQuietly(folder, generationsBy(folder, inUse, (generation, current) => generation > current));
}

export interface UndoneRestore {
  name: string;
  reason: string;
}

export interface OpenedDatabase<T> {
  name: string;
  opened: T;
  /** The newest database, a restore, could not be opened, so an older one is in use. */
  undone: UndoneRestore | null;
}

/** Sorts why a database did not open, so a second start can tell the same failure from a passing one. */
export function failureKind(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/full/i.test(message)) return 'full';
  if (/not a database|malformed|corrupt/i.test(message)) return 'unreadable';
  if (/i\/o|ioerr|disk/i.test(message)) return 'io';
  return 'other';
}

/**
 * After opening: older generations go, newer ones stay. A newer one that failed is removed only when it fails the
 * same way on the next start too; until then the note says which one waits.
 */
export function settleGenerations(
  folder: DatabaseFolder,
  inUse: string,
  undone: UndoneRestore | null,
  before: UndoneRestore | null,
  withStaging: boolean,
  protect: readonly string[] = [],
): UndoneRestore | null {
  removeOlder(folder, inUse, withStaging, protect);
  if (undone === null) return null;
  if (before !== null && before.name === undone.name && before.reason === undone.reason) {
    removeNewer(folder, inUse);
    return null;
  }
  return undone;
}

export function parseUndone(raw: string | null): UndoneRestore | null {
  if (raw === null || raw === '') return null;
  const match = /^(openhoop-r[1-9]\d{0,5}\.db):(full|unreadable|io|other)$/.exec(raw);
  return match === null ? null : { name: match[1] ?? '', reason: match[2] ?? '' };
}

export function serializeUndone(undone: UndoneRestore | null): string {
  return undone === null ? '' : `${undone.name}:${undone.reason}`;
}

/**
 * A restore becomes the database by one rename to a newer name, so the newest name always wins. Until that newest
 * database has been opened, the one before it is still there.
 */
export async function openNewest<T>(folder: DatabaseFolder, open: (name: string) => Promise<T>): Promise<OpenedDatabase<T>> {
  const names = newestFirst(folder.names());
  if (names.length === 0) return { name: FIRST_DATABASE, opened: await open(FIRST_DATABASE), undone: null };
  let failure: { name: string; error: unknown } | null = null;
  for (const name of names) {
    try {
      const opened = await open(name);
      return { name, opened, undone: failure === null ? null : { name: failure.name, reason: failureKind(failure.error) } };
    } catch (error) {
      if (storageProblemOf(error).kind === 'tooNew') throw error;
      failure ??= { name, error };
    }
  }
  throw failure?.error;
}

export function commitStaging(folder: DatabaseFolder): string {
  const names = folder.names();
  if (!names.includes(STAGING_DATABASE)) throw new Error('There is no restored database to use');
  if (SIDE_FILES.some((suffix) => names.includes(`${STAGING_DATABASE}${suffix}`))) throw new Error('The restored database is not closed');
  const name = nextDatabase(names);
  folder.rename(STAGING_DATABASE, name);
  return name;
}
