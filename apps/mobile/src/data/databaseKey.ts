import { keyToHex, parseKeyHex } from './keyHex';

export const DATABASE_KEY_BYTES = 32;

export interface DatabaseKeyHost {
  read(): Promise<string | null>;
  write(hex: string): Promise<void>;
  random(bytes: number): Uint8Array;
  /** Whether there is a database that a new key would lock. */
  hasDatabase(): boolean;
}

/** The stored key is missing or is not a key. Nothing is written: a new key would lock the database for good if the old one can be read again later. */
export class DatabaseKeyError extends Error {
  constructor() {
    super('The stored database key is missing or cannot be read');
    this.name = 'DatabaseKeyError';
  }
}

/** The data in use still opens, but nothing shows that the phone holds its key for the next start. */
export class DatabaseKeyNotKeptError extends DatabaseKeyError {
  constructor() {
    super();
    this.name = 'DatabaseKeyNotKeptError';
  }
}

export async function loadOrCreateDatabaseKey(host: DatabaseKeyHost): Promise<Uint8Array> {
  const existing = parseKeyHex(await host.read());
  if (existing !== null) return existing;
  if (host.hasDatabase()) throw new DatabaseKeyError();
  const fresh = host.random(DATABASE_KEY_BYTES);
  await host.write(keyToHex(fresh));
  return fresh;
}

export interface DatabaseKeyStore extends Pick<DatabaseKeyHost, 'read' | 'write'> {
  setAside(value: string): Promise<void>;
}

/** Makes the key store hold this key. Another value it held is set aside before it is replaced. */
export async function storeDatabaseKey(store: DatabaseKeyStore, key: Uint8Array): Promise<void> {
  const hex = keyToHex(key);
  const stored = await store.read();
  if (stored === hex) return;
  if (stored !== null) await store.setAside(stored);
  await store.write(hex);
  if ((await store.read()) !== hex) throw new DatabaseKeyError();
}
