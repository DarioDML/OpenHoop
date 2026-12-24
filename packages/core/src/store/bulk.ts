import { itemAt } from '@openhoop/protocol/guards';
import type { SqlDriver, SqlValue } from './types';

const MAX_PARAMS_PER_STATEMENT = 8000;

function repeatPlaceholder(placeholder: string, count: number): string {
  if (count <= 0) return '';
  if (count === 1) return placeholder;
  const parts = new Array<string>(count);
  for (let i = 0; i < count; i++) parts[i] = placeholder;
  return parts.join(', ');
}

export async function bulkInsert(
  driver: SqlDriver,
  head: string,
  columnCount: number,
  rows: SqlValue[][],
  tail = '',
): Promise<number> {
  const total = rows.length;
  if (total === 0) return 0;
  const rowsPerStatement = Math.max(1, Math.floor(MAX_PARAMS_PER_STATEMENT / columnCount));
  const placeholder = `(${new Array<string>(columnCount).fill('?').join(', ')})`;
  const fullSql = total >= rowsPerStatement ? `${head} VALUES ${repeatPlaceholder(placeholder, rowsPerStatement)}${tail}` : '';
  let changes = 0;
  for (let start = 0; start < total; start += rowsPerStatement) {
    const end = start + rowsPerStatement < total ? start + rowsPerStatement : total;
    const count = end - start;
    const params = new Array<SqlValue>(count * columnCount);
    let p = 0;
    for (let i = start; i < end; i++) {
      const row = itemAt(rows, i);
      for (let c = 0; c < columnCount; c++) {
        const value = row[c];
        if (value === undefined) throw new RangeError(`a row for "${head}" has no value for column ${c + 1}`);
        params[p++] = value;
      }
    }
    const sql = count === rowsPerStatement ? fullSql : `${head} VALUES ${repeatPlaceholder(placeholder, count)}${tail}`;
    changes += (await driver.run(sql, params)).changes;
  }
  return changes;
}
