import { mkdir, open, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { consoleLinesCsv, exportCsvParts, exportFiles } from '@openhoop/core';
import type { ExportTable, SampleMonth, Store } from '@openhoop/core';
import { CliError, UsageError } from '../args';
import type { Command, CommandResult } from '../command';
import type { Context } from '../context';
import { buildDaysExport, serializeDaysExport } from '@openhoop/core/days-json';
import { APP_VERSION } from '../appVersion';
import { chooseStored } from '../devices';

const TABLES: readonly ExportTable[] = [
  'devices',
  'samples_1hz',
  'daily_metrics',
  'sleeps',
  'sleep_stages',
  'workouts',
  'events',
  'battery_pack_events',
  'console_log',
  'raw_chunks',
  'ecg_recordings',
];
const DATABASE_NAME = 'openhoop.db';
const DAYS_NAME = 'openhoop_days.json';
const LIVE_FOLDER = '--dir must not be the folder that holds the live database';

export function resolveExportDir(text: string | undefined): string {
  if (text === undefined || text.length === 0 || text.includes('\0')) throw new UsageError('export needs --dir <path>');
  return resolve(text);
}

async function exportDays(ctx: Context, dir: string): Promise<CommandResult> {
  if (relative(dir, dirname(ctx.dbPath)) === '') throw new CliError(LIVE_FOLDER);
  const store = await ctx.store();
  const device = chooseStored(await store.listDevices(), ctx.deviceSelector);
  const records = await store.listDays(device.id, '0000-01-01', '9999-12-31');
  const data = buildDaysExport(records, { generatedAt: new Date(ctx.nowMs()), appVersion: APP_VERSION });
  const text = serializeDaysExport(data);
  const file = join(dir, DAYS_NAME);
  await mkdir(dir, { recursive: true });
  await writeFile(file, text, 'utf8');
  const bytes = Buffer.byteLength(text);
  ctx.log(`${file}  ${bytes} bytes`);
  ctx.log(`Exported ${data.days.length} days to ${file}`);
  return { json: { dir, files: [{ file, bytes }] } };
}

async function writeCsv(store: Store, table: ExportTable, month: SampleMonth | null, file: string): Promise<number> {
  const handle = await open(file, 'w');
  let bytes = 0;
  try {
    await exportCsvParts(
      store,
      table,
      async (text) => {
        await handle.writeFile(text, 'utf8');
        bytes += Buffer.byteLength(text);
      },
      undefined,
      undefined,
      month,
    );
  } finally {
    await handle.close();
  }
  return bytes;
}

async function run(ctx: Context): Promise<CommandResult> {
  const dir = resolveExportDir(ctx.args.string('dir'));
  if (ctx.dbPath === ':memory:') throw new CliError('there is nothing to export from an in-memory database');
  if (ctx.args.flag('days')) return exportDays(ctx, dir);
  const store = await ctx.store();
  await mkdir(dir, { recursive: true });
  const target = join(dir, DATABASE_NAME);
  if (resolve(target) === resolve(ctx.dbPath)) throw new CliError(LIVE_FOLDER);

  await rm(target, { force: true });
  await store.driver.run('VACUUM INTO ?', [target]);
  const files: { file: string; bytes: number }[] = [{ file: target, bytes: (await stat(target)).size }];
  for (const table of TABLES) {
    await rm(join(dir, `${table}.csv`), { force: true });
    for (const { name, month } of await exportFiles(store, table)) {
      const file = join(dir, `${name}.csv`);
      files.push({ file, bytes: await writeCsv(store, table, month, file) });
    }
  }
  const linesCsv = await consoleLinesCsv(store);
  const linesFile = join(dir, 'console_lines.csv');
  await writeFile(linesFile, linesCsv, 'utf8');
  files.push({ file: linesFile, bytes: Buffer.byteLength(linesCsv) });
  for (const { file, bytes } of files) ctx.log(`${file}  ${bytes} bytes`);
  ctx.log(`Exported ${files.length} files to ${dir}`);
  return { json: { dir, files } };
}

export const exportCommand: Command = {
  name: 'export',
  summary: 'Write the database and CSV files, the per-second samples per month; with --days only your days',
  usage: ['export --dir <path>', 'export --days --dir <path>'],
  options: { dir: { type: 'string' }, days: { type: 'boolean' } },
  bluetooth: false,
  run,
};
