import { attachBackup, copySchemaVersion, markBackup, type SqlDriver } from '@openhoop/core';

const SCHEMA = 'backup';
export const EXPORT_SQL = `SELECT sqlcipher_export('${SCHEMA}')`;
export const DETACH_SQL = `DETACH DATABASE ${SCHEMA}`;

async function attached(driver: SqlDriver, path: string, key: string, work: () => Promise<void>): Promise<void> {
  await attachBackup(driver, SCHEMA, path, key);
  try {
    await work();
  } finally {
    await driver.exec(DETACH_SQL);
  }
}

/** SQLCipher itself encrypts the copy with the passphrase; no plain text of it ever reaches the disk. */
export async function writeBackup(driver: SqlDriver, path: string, key: string, madeAtS: number, installId: string): Promise<void> {
  if (key === '') throw new Error('A backup needs a passphrase');
  await attached(driver, path, key, async () => {
    await driver.exec(EXPORT_SQL);
    await copySchemaVersion(driver, SCHEMA);
    await markBackup(driver, SCHEMA, madeAtS, installId);
  });
  await attached(driver, path, key, async () => {
    const damage = await driver.all(`PRAGMA ${SCHEMA}.cipher_integrity_check`);
    if (damage.length > 0) throw new Error('The backup file does not read back');
  });
}
