import { keyToHex, parseKeyHex } from './keyHex';

export const DATABASE_KEY_BYTES = 32;

export interface DatabaseKeyHost {
  read(): Promise<string | null>;
  write(hex: string): Promise<void>;
  random(bytes: number): Uint8Array;
  hasDatabase(): boolean;
}

/** The stored key is not a key. It is left where it is: replacing it would lock the database for good. */
export class DatabaseKeyError extends Error {
  constructor() {
    super('The stored database key cannot be read');
    this.name = 'DatabaseKeyError';
  }
}

export async function loadOrCreateDatabaseKey(host: DatabaseKeyHost): Promise<Uint8Array> {
  const stored = await host.read();
  const existing = parseKeyHex(stored);
  if (existing !== null) return existing;
  if (stored !== null && host.hasDatabase()) throw new DatabaseKeyError();
  const fresh = host.random(DATABASE_KEY_BYTES);
  await host.write(keyToHex(fresh));
  return fresh;
}
