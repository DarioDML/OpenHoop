import { consoleLines } from './consoleLines';
import type { ExportTable, SqlValue, Store } from './store/types';

interface ExportSpec {
  columns: readonly string[];
  select: string;
  order: string;
  /** The order as a primary key of NOT NULL columns: pages then continue after the last row instead of counting past an offset. */
  key?: readonly string[];
}

const EXPORTS: Record<ExportTable, ExportSpec> = {
  devices: {
    columns: ['id', 'ble_id', 'name', 'model', 'firmware', 'serial', 'owner_since', 'config_snapshot'],
    select: 'id, ble_id, name, model, firmware, serial, owner_since, config_snapshot',
    order: 'id',
  },
  samples_1hz: {
    columns: ['device_id', 't', 'source', 'hr', 'rr', 'steps', 'skin_temp_c', 'spo2_raw', 'state', 'motion_g', 'aux_temp_c', 'hr_quality', 'chunk_id'],
    select: 'device_id, t, source, hr, rr, steps, skin_temp_c, spo2_raw, state, motion_g, aux_temp_dc / 10.0 AS aux_temp_c, hr_quality, chunk_id',
    order: 'device_id, t, source',
    key: ['device_id', 't', 'source'],
  },
  daily_metrics: {
    columns: ['device_id', 'day', 'readiness', 'load', 'sleep_score', 'record'],
    select: 'device_id, day, readiness, load, sleep_score, record',
    order: 'device_id, day',
    key: ['device_id', 'day'],
  },
  sleeps: {
    columns: ['id', 'device_id', 'day', 'onset', 'offset', 'asleep_s', 'in_bed_s', 'nap', 'source'],
    select: 'id, device_id, day, onset, offset, asleep_s, in_bed_s, nap, source',
    order: 'device_id, day, onset',
  },
  sleep_edits: {
    columns: ['id', 'device_id', 'target_onset', 'target_offset', 'onset', 'offset', 'created_at', 'removed', 'role'],
    select: 'id, device_id, target_onset, target_offset, onset, offset, created_at, removed, role',
    order: 'device_id, onset, id',
    key: ['device_id', 'onset', 'id'],
  },
  sleep_stages: {
    columns: ['device_id', 't', 'stage'],
    select: 'device_id, t, stage',
    order: 'device_id, t',
    key: ['device_id', 't'],
  },
  workouts: {
    columns: ['id', 'device_id', 'day', 'start', 'end', 'zone_seconds', 'avg_hr', 'max_hr', 'source', 'label'],
    select: 'id, device_id, day, start, "end", zone_seconds, avg_hr, max_hr, source, label',
    order: 'device_id, day, start',
  },
  activities: {
    columns: [
      'id', 'device_id', 'source', 'detected_start', 'type', 'start', 'end', 'paused', 'note', 'deleted_at', 'active_s',
      'load', 'load_reason', 'zone_seconds', 'avg_hr', 'max_hr', 'hr_seconds', 'active_minutes', 'created_at', 'updated_at', 'merged_into', 'merge_created',
    ],
    select:
      'id, device_id, source, detected_start, type, start, "end", paused, note, deleted_at, active_s, load, load_reason, zone_seconds, avg_hr, max_hr, hr_seconds, active_minutes, created_at, updated_at, merged_into, merge_created',
    order: 'device_id, start, id',
    key: ['device_id', 'start', 'id'],
  },
  events: {
    columns: ['id', 'device_id', 't', 'event', 'name', 'payload_hex', 'chunk_id'],
    select: 'id, device_id, t, event, name, payload_hex, chunk_id',
    order: 'device_id, t, id',
    key: ['device_id', 't', 'id'],
  },
  battery_pack_events: {
    columns: ['id', 'device_id', 't', 'event', 'name', 'payload_hex', 'chunk_id'],
    select: 'id, device_id, t, event, name, payload_hex, chunk_id',
    order: 'device_id, t, id',
    key: ['device_id', 't', 'id'],
  },
  console_log: {
    columns: ['id', 'device_id', 't', 'sequence', 'text', 'chunk_id'],
    select: 'id, device_id, t, sequence, text, chunk_id',
    order: 'device_id, t, sequence',
    key: ['device_id', 't', 'sequence'],
  },
  raw_chunks: {
    columns: ['id', 'device_id', 'received_at', 'clock_offset_s', 'restart_offset_s', 'frame_count', 'unknown_frames', 'end_token', 'sha256'],
    select:
      'id, device_id, received_at, clock_offset_s, restart_offset_s, frame_count, unknown_frames, hex(end_token) AS end_token, hex(sha256) AS sha256',
    order: 'device_id, id',
    key: ['device_id', 'id'],
  },
  body_measurements: {
    columns: ['id', 'day', 'weight_kg', 'body_fat_pct', 'created_at', 'source', 'origin', 'external_id', 'deleted_at', 'lean_mass_kg'],
    select: 'id, day, weight_kg, body_fat_pct, created_at, source, origin, external_id, deleted_at, lean_mass_kg',
    order: 'day, id',
  },
  lab_results: {
    columns: ['id', 'biomarker', 'unit', 'value', 'day', 'ref_low', 'ref_high', 'note', 'created_at'],
    select: 'id, biomarker, unit, value, day, ref_low, ref_high, note, created_at',
    order: 'day, id',
  },
  coach_conversations: {
    columns: ['id', 'title', 'created_at', 'updated_at'],
    select: 'id, title, created_at, updated_at',
    order: 'id',
  },
  coach_messages: {
    columns: ['id', 'conversation_id', 'role', 'text', 'chips', 'created_at'],
    select: 'id, conversation_id, role, text, chips, created_at',
    order: 'conversation_id, id',
  },
  coach_memory: {
    columns: ['id', 'text', 'source', 'created_at', 'updated_at', 'kind'],
    select: 'id, text, source, created_at, updated_at, kind',
    order: 'id',
  },
  cycle_periods: {
    columns: ['id', 'start_day', 'end_day', 'flow', 'created_at'],
    select: 'id, start_day, end_day, flow, created_at',
    order: 'start_day, id',
  },
  symptom_logs: {
    columns: ['id', 'day', 'symptom', 'intensity', 'created_at'],
    select: 'id, day, symptom, intensity, created_at',
    order: 'day, id',
  },
  pregnancy: {
    columns: ['id', 'due_day', 'created_at'],
    select: 'id, due_day, created_at',
    order: 'id',
  },
  strength_exercises: {
    columns: ['id', 'name', 'muscle', 'created_at'],
    select: 'id, name, muscle, created_at',
    order: 'id',
  },
  strength_templates: {
    columns: ['id', 'name', 'created_at', 'updated_at'],
    select: 'id, name, created_at, updated_at',
    order: 'id',
  },
  strength_template_items: {
    columns: ['id', 'template_id', 'position', 'exercise_key', 'exercise_name', 'muscle', 'sets', 'reps', 'weight_kg', 'phase'],
    select: 'id, template_id, position, exercise_key, exercise_name, muscle, sets, reps, weight_kg, phase',
    order: 'template_id, position, id',
  },
  strength_sessions: {
    columns: ['id', 'template_id', 'name', 'day', 'started_at', 'ended_at', 'session_rpe'],
    select: 'id, template_id, name, day, started_at, ended_at, session_rpe',
    order: 'started_at, id',
  },
  strength_session_exercises: {
    columns: ['id', 'session_id', 'position', 'exercise_key', 'exercise_name', 'muscle', 'sets', 'reps', 'weight_kg', 'phase'],
    select: 'id, session_id, position, exercise_key, exercise_name, muscle, sets, reps, weight_kg, phase',
    order: 'session_id, position, id',
  },
  strength_sets: {
    columns: ['id', 'session_id', 'exercise_key', 'exercise_name', 'muscle', 'reps', 'weight_kg', 'rpe', 'done_at', 'phase'],
    select: 'id, session_id, exercise_key, exercise_name, muscle, reps, weight_kg, rpe, done_at, phase',
    order: 'session_id, id',
  },
  journal_notes: {
    columns: ['id', 'day', 'body', 'tags', 'created_at'],
    select: 'id, day, body, tags, created_at',
    order: 'day, id',
  },
  vendor_cycles: {
    columns: ['start_t', 'end_t', 'tz_offset_s', 'day', 'recovery_pct', 'resting_hr', 'hrv_ms', 'skin_temp_c', 'spo2_pct', 'respiratory_rate', 'day_strain', 'source', 'imported_at'],
    select: 'start_t, end_t, tz_offset_s, day, recovery_pct, resting_hr, hrv_ms, skin_temp_c, spo2_pct, respiratory_rate, day_strain, source, imported_at',
    order: 'start_t',
  },
  vendor_sleeps: {
    columns: [
      'onset',
      'wake',
      'tz_offset_s',
      'day',
      'nap',
      'performance_pct',
      'asleep_min',
      'in_bed_min',
      'light_min',
      'deep_min',
      'rem_min',
      'awake_min',
      'efficiency_pct',
      'consistency_pct',
      'respiratory_rate',
      'source',
      'imported_at',
    ],
    select:
      'onset, wake, tz_offset_s, day, nap, performance_pct, asleep_min, in_bed_min, light_min, deep_min, rem_min, awake_min, efficiency_pct, consistency_pct, respiratory_rate, source, imported_at',
    order: 'onset',
  },
  vendor_workouts: {
    columns: ['start_t', 'end_t', 'tz_offset_s', 'day', 'activity', 'strain', 'avg_hr', 'max_hr', 'source', 'imported_at'],
    select: 'start_t, end_t, tz_offset_s, day, activity, strain, avg_hr, max_hr, source, imported_at',
    order: 'start_t',
  },
  vendor_journal: {
    columns: ['cycle_start', 'question', 'tz_offset_s', 'day', 'answered_yes', 'notes', 'source', 'imported_at'],
    select: 'cycle_start, question, tz_offset_s, day, answered_yes, notes, source, imported_at',
    order: 'cycle_start, question',
  },
  route_points: {
    columns: ['activity_id', 'seq', 'segment', 't_ms', 'lat', 'lon', 'alt_m', 'accuracy_m'],
    select: 'activity_id, seq, segment, t_ms, lat, lon, alt_m, accuracy_m',
    order: 'activity_id, seq',
    key: ['activity_id', 'seq'],
  },
  ecg_recordings: {
    columns: ['id', 'device_id', 't', 'duration_ms', 'sample_count', 'rate_hz', 'wrist', 'symptoms', 'samples_i16le'],
    select: 'id, device_id, t, duration_ms, sample_count, rate_hz, wrist, symptoms, hex(data) AS samples_i16le',
    order: 'device_id, t, id',
    key: ['device_id', 't', 'id'],
  },
  cuff_readings: {
    columns: ['id', 't', 'systolic', 'diastolic', 'pulse', 'created_at'],
    select: 'id, t, systolic, diastolic, pulse, created_at',
    order: 't, id',
  },
};

const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[+-]?\d+(\.\d+)?$/;

function cell(value: SqlValue | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') return '';
  if (value.length === 0) return '';
  const text = FORMULA_START.test(value) && !PLAIN_NUMBER.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function formatCsvRows(columns: readonly string[], rows: readonly Record<string, SqlValue>[]): string {
  const nRows = rows.length;
  const nCols = columns.length;
  const lines = new Array<string>(nRows);
  const colsBuf = new Array<string>(nCols);
  for (let r = 0; r < nRows; r++) {
    const row = rows[r] as Record<string, SqlValue>;
    for (let c = 0; c < nCols; c++) colsBuf[c] = cell(row[columns[c] as string]);
    lines[r] = colsBuf.join(',');
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function csvText(columns: readonly string[], rows: readonly Record<string, SqlValue>[]): string {
  if (rows.length === 0) return `${columns.join(',')}\r\n`;
  return `${columns.join(',')}\r\n${formatCsvRows(columns, rows)}`;
}

/** Rows per query: small enough that one page never strains a phone's memory on its way out of SQLite. */
export const EXPORT_PAGE_ROWS = 50_000;

export type ExportPartSink = (text: string) => Promise<void>;
/** Told how many rows each page held, after its text went to the part sink. */
export type ExportRowCounter = (rows: number) => void;

const ignoreRows: ExportRowCounter = () => undefined;

function exportSpec(table: ExportTable): ExportSpec {
  if (!Object.prototype.hasOwnProperty.call(EXPORTS, table)) throw new Error(`Table cannot be exported: ${String(table)}`);
  return EXPORTS[table];
}

type RowsSink = (rows: Record<string, SqlValue>[]) => Promise<void>;

async function eachPageAfterKey(store: Store, table: ExportTable, spec: ExportSpec, key: readonly string[], pageRows: number, onRows: RowsSink): Promise<void> {
  const after = ` WHERE (${key.join(', ')}) > (${key.map(() => '?').join(', ')})`;
  let last: SqlValue[] | null = null;
  for (;;) {
    const rows: Record<string, SqlValue>[] = await store.driver.all<Record<string, SqlValue>>(
      `SELECT ${spec.select} FROM ${table}${last === null ? '' : after} ORDER BY ${spec.order} LIMIT ?`,
      [...(last ?? []), pageRows],
    );
    if (rows.length > 0) await onRows(rows);
    const final = rows[rows.length - 1];
    if (rows.length < pageRows || final === undefined) return;
    last = key.map((column) => final[column] ?? null);
  }
}

/** A calendar month in UTC, from its first second up to the first second of the next one. */
export interface SampleMonth {
  month: string;
  from: number;
  to: number;
}

function monthOf(t: number): SampleMonth {
  const date = new Date(t * 1000);
  const [year, month] = [date.getUTCFullYear(), date.getUTCMonth()];
  return { month: date.toISOString().slice(0, 7), from: Date.UTC(year, month, 1) / 1000, to: Date.UTC(year, month + 1, 1) / 1000 };
}

async function sampleMonths(store: Store): Promise<SampleMonth[]> {
  const devices = await store.driver.all<{ id: number }>('SELECT id FROM devices');
  const months: SampleMonth[] = [];
  for (let from = Number.MIN_SAFE_INTEGER; ; ) {
    let first = Infinity;
    for (const { id } of devices) {
      const [row] = await store.driver.all<{ t: number | null }>('SELECT MIN(t) AS t FROM samples_1hz WHERE device_id = ? AND t >= ?', [id, from]);
      first = Math.min(first, row?.t ?? Infinity);
    }
    if (first === Infinity) return months;
    const month = monthOf(first);
    months.push(month);
    from = month.to;
  }
}

export interface ExportFile {
  /** Without an extension. */
  name: string;
  month: SampleMonth | null;
}

/** The files a table is exported as. The per-second samples grow without end, so each month of them is a file of its own. */
export async function exportFiles(store: Store, table: ExportTable): Promise<ExportFile[]> {
  exportSpec(table);
  const months = table === 'samples_1hz' ? await sampleMonths(store) : [];
  return months.length === 0 ? [{ name: table, month: null }] : months.map((month) => ({ name: `${table}_${month.month}`, month }));
}

async function eachPageOfMonth(store: Store, spec: ExportSpec, { from, to }: SampleMonth, pageRows: number, onRows: RowsSink): Promise<void> {
  for (const { id } of await store.driver.all<{ id: number }>('SELECT id FROM devices ORDER BY id')) {
    let last: SqlValue[] = [from, ''];
    for (;;) {
      const rows: Record<string, SqlValue>[] = await store.driver.all<Record<string, SqlValue>>(
        `SELECT ${spec.select} FROM samples_1hz WHERE device_id = ? AND t < ? AND (t, source) > (?, ?) ORDER BY t, source LIMIT ?`,
        [id, to, ...last, pageRows],
      );
      if (rows.length > 0) await onRows(rows);
      const final = rows[rows.length - 1];
      if (rows.length < pageRows || final === undefined) break;
      last = [final.t ?? null, final.source ?? null];
    }
  }
}

/** Every order ends in a unique key, so consecutive pages neither repeat nor skip a row. */
async function eachPage(store: Store, table: ExportTable, spec: ExportSpec, month: SampleMonth | null, pageRows: number, onRows: RowsSink): Promise<void> {
  if (month !== null) {
    if (table !== 'samples_1hz') throw new Error(`Only samples_1hz is exported by month, not ${table}`);
    return eachPageOfMonth(store, spec, month, pageRows, onRows);
  }
  if (spec.key !== undefined) return eachPageAfterKey(store, table, spec, spec.key, pageRows, onRows);
  for (let offset = 0; ; offset += pageRows) {
    const rows = await store.driver.all<Record<string, SqlValue>>(`SELECT ${spec.select} FROM ${table} ORDER BY ${spec.order} LIMIT ? OFFSET ?`, [pageRows, offset]);
    if (rows.length > 0) await onRows(rows);
    if (rows.length < pageRows) return;
  }
}

export async function exportCsvParts(store: Store, table: ExportTable, onPart: ExportPartSink, pageRows = EXPORT_PAGE_ROWS, onRows = ignoreRows, month: SampleMonth | null = null): Promise<void> {
  const spec = exportSpec(table);
  await onPart(`${spec.columns.join(',')}\r\n`);
  await eachPage(store, table, spec, month, pageRows, async (rows) => {
    await onPart(formatCsvRows(spec.columns, rows));
    onRows(rows.length);
  });
}

async function collect(write: (onPart: ExportPartSink) => Promise<void>): Promise<string> {
  const parts: string[] = [];
  await write(async (text) => {
    parts.push(text);
  });
  return parts.join('');
}

export async function exportCsv(store: Store, table: ExportTable): Promise<string> {
  return collect((onPart) => exportCsvParts(store, table, onPart));
}

function serializeJsonValue(value: SqlValue | undefined): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (typeof value === 'string') {
    const len = value.length;
    for (let i = 0; i < len; i++) {
      const c = value.charCodeAt(i);
      if (c < 32 || c === 34 || c === 92 || c >= 0xd800) return JSON.stringify(value);
    }
    return `"${value}"`;
  }
  return 'null';
}

export async function exportJsonParts(store: Store, table: ExportTable, onPart: ExportPartSink, pageRows = EXPORT_PAGE_ROWS, onRows = ignoreRows, month: SampleMonth | null = null): Promise<void> {
  const spec = exportSpec(table);
  const cols = spec.columns;
  const nCols = cols.length;
  const prefixes = new Array<string>(nCols);
  for (let c = 0; c < nCols; c++) {
    prefixes[c] = c === 0 ? `{"${cols[c] as string}":` : `,"${cols[c] as string}":`;
  }
  let first = true;
  await onPart('[');
  await eachPage(store, table, spec, month, pageRows, async (rows) => {
    const nRows = rows.length;
    const objects = new Array<string>(nRows);
    for (let r = 0; r < nRows; r++) {
      const row = rows[r] as Record<string, SqlValue>;
      let s = '';
      for (let c = 0; c < nCols; c++) {
        s += (prefixes[c] as string) + serializeJsonValue(row[cols[c] as string]);
      }
      objects[r] = nCols === 0 ? '{}' : `${s}}`;
    }
    await onPart(`${first ? '' : ','}${objects.join(',')}`);
    first = false;
    onRows(nRows);
  });
  await onPart(']\n');
}

export async function exportJson(store: Store, table: ExportTable): Promise<string> {
  return collect((onPart) => exportJsonParts(store, table, onPart));
}

/**
 * About how many rows a table will export, for a progress bar. Counting the per-second samples would read every page
 * of the largest table, so they are estimated as one row per second between each band's first and last sample.
 */
export async function exportRowEstimate(store: Store, table: ExportTable): Promise<number> {
  exportSpec(table);
  if (table !== 'samples_1hz') {
    const [row] = await store.driver.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`);
    return row?.n ?? 0;
  }
  let rows = 0;
  for (const { id } of await store.driver.all<{ id: number }>('SELECT id FROM devices')) {
    const [span] = await store.driver.all<{ first: number | null; last: number | null }>(
      'SELECT (SELECT MIN(t) FROM samples_1hz WHERE device_id = ?1) AS first, (SELECT MAX(t) FROM samples_1hz WHERE device_id = ?1) AS last',
      [id],
    );
    if (span?.first !== null && span?.first !== undefined && span.last !== null) rows += span.last - span.first + 1;
  }
  return rows;
}

export async function consoleLinesCsv(store: Store): Promise<string> {
  const devices = await store.driver.all<{ id: number }>('SELECT DISTINCT device_id AS id FROM console_log ORDER BY device_id');
  const lines = ['device_id,t,text'];
  for (const { id } of devices) {
    for (const line of await consoleLines(store, id)) lines.push([id, line.t, line.text].map(cell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
