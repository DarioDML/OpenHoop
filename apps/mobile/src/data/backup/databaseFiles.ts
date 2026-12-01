import { storageProblemOf } from '../storageProblem';

export const FIRST_DATABASE = 'openhoop.db';
export const STAGING_DATABASE = 'openhoop-staging.db';

const RESTORED = /^openhoop-r([1-9]\d{0,5})\.db$/;
const SIDE_FILES = ['-wal', '-shm', '-journal'] as const;

export interface DatabaseFolder {
  names(): string[];
  remove(name: string): void;
  /** Fails when the new name is taken. */
  rename(from: string, to: string): void;
}

function generationOf(name: string): number | null {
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

/** Removes every database except the one in use. A file that cannot be removed now is removed on the next start. */
export function removeOthers(folder: DatabaseFolder, inUse: string): void {
  for (const name of [STAGING_DATABASE, ...newestFirst(folder.names())]) {
    if (name === inUse) continue;
    try {
      removeDatabase(folder, name);
    } catch {
      continue;
    }
  }
}

export interface OpenedDatabase<T> {
  name: string;
  opened: T;
  /** A restored database could not be opened, so the one from before the restore is in use. */
  undone: boolean;
}

/**
 * A restore becomes the database by one rename to a newer name, so the newest name always wins. Until that newest
 * database has been opened, the one before it is still there.
 */
export async function openNewest<T>(folder: DatabaseFolder, open: (name: string) => Promise<T>): Promise<OpenedDatabase<T>> {
  const names = newestFirst(folder.names());
  if (names.length === 0) return { name: FIRST_DATABASE, opened: await open(FIRST_DATABASE), undone: false };
  let failure: { error: unknown } | null = null;
  for (const name of names) {
    try {
      return { name, opened: await open(name), undone: failure !== null };
    } catch (error) {
      if (storageProblemOf(error).kind === 'tooNew') throw error;
      failure ??= { error };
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
