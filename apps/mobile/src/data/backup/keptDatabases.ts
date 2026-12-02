import { SIDE_FILES, generationOf, newestFirst, settleGenerations, type DatabaseFolder, type UndoneRestore } from './databaseFiles';
import type { KeptDatabase } from './state';

/** A database that could not be opened is set aside here when a restore replaces it, and only the wearer removes it. */
export const KEPT_FOLDER = 'openhoop-kept';
export const MAX_KEPT = 2;
/** Written into the restored database, so the move happens on the start that first opens it and resumes after a crash. */
export const KEEP_KEY = 'restore.keep';

const KEPT_NAME = /^openhoop-kept-(\d{4}-\d{2}-\d{2})(?:-([2-9]))?\.db$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MOST_A_DAY = 9;

export interface KeptShelf {
  names(): string[];
  bytes(name: string): number;
  remove(name: string): void;
  /** Moves a file of the database folder onto the shelf under a new name; fails when that name is taken. */
  take(from: string, as: string): Promise<void>;
}

export interface KeepItem {
  from: string;
  as: string;
}

function keptFiles(name: string): string[] {
  return [name, ...SIDE_FILES.map((suffix) => `${name}${suffix}`)];
}

export function isKeptName(name: string): boolean {
  return KEPT_NAME.test(name);
}

/** The kept databases, newest day first, each with the size of its file and its logs. */
export function keptOn(shelf: KeptShelf): KeptDatabase[] {
  const names = shelf.names();
  const present = new Set(names);
  return names
    .flatMap((name) => {
      const match = KEPT_NAME.exec(name);
      if (match === null) return [];
      const bytes = keptFiles(name)
        .filter((file) => present.has(file))
        .reduce((sum, file) => sum + shelf.bytes(file), 0);
      return [{ name, day: match[1] ?? '', bytes }];
    })
    .sort((a, b) => (a.day === b.day ? b.name.localeCompare(a.name) : b.day.localeCompare(a.day)));
}

function freeName(day: string, taken: ReadonlySet<string>): string | null {
  for (let n = 1; n <= MOST_A_DAY; n++) {
    const name = n === 1 ? `openhoop-kept-${day}.db` : `openhoop-kept-${day}-${n}.db`;
    if (!taken.has(name)) return name;
  }
  return null;
}

/** Every database in the folder goes on the shelf, under today's date; null when that would make more than MAX_KEPT. */
export function planKeeping(databaseNames: readonly string[], shelfNames: readonly string[], day: string): KeepItem[] | null {
  if (!DAY.test(day)) return null;
  const from = newestFirst(databaseNames);
  if (shelfNames.filter(isKeptName).length + from.length > MAX_KEPT) return null;
  const taken = new Set(shelfNames);
  const plan: KeepItem[] = [];
  for (const name of from) {
    const as = freeName(day, taken);
    if (as === null) return null;
    taken.add(as);
    plan.push({ from: name, as });
  }
  return plan;
}

export function serializeKeep(plan: readonly KeepItem[]): string {
  return plan.map((item) => `${item.from}>${item.as}`).join(';');
}

export function parseKeep(raw: string | null): KeepItem[] {
  if (raw === null || raw === '') return [];
  return raw.split(';').flatMap((part) => {
    const [from = '', as = '', ...rest] = part.split('>');
    return rest.length === 0 && generationOf(from) !== null && isKeptName(as) ? [{ from, as }] : [];
  });
}

/**
 * Moves each planned database with its logs onto the shelf and returns the ones not finished yet. The logs go first:
 * a database without its log is still whole, a log left beside a later database of the same name is not.
 * The database in use and newer ones are never moved.
 */
export async function keepAside(folder: DatabaseFolder, shelf: KeptShelf, plan: readonly KeepItem[], inUse: string): Promise<KeepItem[]> {
  const current = generationOf(inUse) ?? 0;
  const left: KeepItem[] = [];
  for (const item of plan) {
    const generation = generationOf(item.from);
    if (generation === null || generation >= current) continue;
    try {
      const present = new Set(folder.names());
      for (const suffix of [...SIDE_FILES, '']) {
        if (present.has(`${item.from}${suffix}`)) await shelf.take(`${item.from}${suffix}`, `${item.as}${suffix}`);
      }
    } catch {
      left.push(item);
    }
  }
  return left;
}

export interface Settled {
  /** Planned moves that did not finish; they are tried again on the next start. */
  left: KeepItem[];
  waiting: UndoneRestore | null;
}

/** What a start does once the newest database opened: first the planned moves, then the older databases that may go. */
export async function settleAfterOpen(
  folder: DatabaseFolder,
  shelf: KeptShelf,
  inUse: string,
  plan: readonly KeepItem[],
  undone: UndoneRestore | null,
  before: UndoneRestore | null,
  withStaging: boolean,
): Promise<Settled> {
  const left = await keepAside(folder, shelf, plan, inUse);
  const waiting = settleGenerations(
    folder,
    inUse,
    undone,
    before,
    withStaging,
    left.map((item) => item.from),
  );
  return { left, waiting };
}

/** Deleting all data takes the kept databases too, and anything a cut-off move left on the shelf. */
export function removeAllKept(shelf: KeptShelf): void {
  for (const name of shelf.names()) shelf.remove(name);
}

/** Only the wearer removes a kept database, with its logs. */
export function removeKept(shelf: KeptShelf, name: string): boolean {
  if (!isKeptName(name)) return false;
  const present = new Set(shelf.names());
  if (!present.has(name)) return false;
  for (const file of keptFiles(name).reverse()) if (present.has(file)) shelf.remove(file);
  return true;
}
