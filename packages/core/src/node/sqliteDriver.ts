import { DatabaseSync } from 'node:sqlite';
import type { StatementSync } from 'node:sqlite';
import { createSerialDriver } from '../store/serialDriver';
import type { SqlDriver, SqlValue } from '../store/types';

const MAX_CACHED_STATEMENTS = 512;

export function openNodeDriver(path: string): SqlDriver {
  const db = new DatabaseSync(path);
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = FULL');
  db.exec('PRAGMA foreign_keys = ON');

  const cache = new Map<string, StatementSync>();
  const prepare = (sql: string): StatementSync => {
    let stmt = cache.get(sql);
    if (stmt === undefined) {
      if (cache.size >= MAX_CACHED_STATEMENTS) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      stmt = db.prepare(sql);
      cache.set(sql, stmt);
    }
    return stmt;
  };

  return createSerialDriver({
    async exec(sql) {
      cache.clear();
      db.exec(sql);
    },
    async run(sql, params) {
      const result = prepare(sql).run(...params);
      return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) };
    },
    async all<T extends Record<string, SqlValue>>(sql: string, params: SqlValue[]): Promise<T[]> {
      const rows: unknown = prepare(sql).all(...params);
      return rows as T[];
    },
    async close() {
      cache.clear();
      db.close();
    },
  });
}
