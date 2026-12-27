import { SLEEP_STAGES, toDisplayLoadOrNull, type SleepStage } from '@openhoop/analytics';
import type { DayRecord, Derived } from '@openhoop/core';
import type { Command, CommandResult } from '../command';
import type { Context } from '../context';
import { chooseStored } from '../devices';
import { formatDuration, table } from '../format';

const DEFAULT_LAST = 14;

const STAGE_HEADERS: Record<SleepStage, string> = { wake: 'Wake min', light: 'Light min', deep: 'Deep min', rem: 'REM min' };

function cell(derived: Derived, decimals = 0): string {
  return derived.value === null ? '-' : derived.value.toFixed(decimals);
}

function wideCells(day: DayRecord): string[] {
  const totals = day.sleep.stages?.totals ?? null;
  return [
    cell(day.respiratoryRate, 1),
    cell(day.spo2),
    cell(day.skinTempC, 1),
    ...SLEEP_STAGES.map((stage) => (totals === null ? '-' : String(totals[stage] / 60))),
    day.steps?.toString() ?? '-',
  ];
}

function sleepDuration(day: DayRecord): string {
  return day.sleep.asleepS === null ? '-' : formatDuration(day.sleep.asleepS);
}

function missing(day: DayRecord, wide: boolean): string[] {
  const entries: [string, Derived][] = [
    ['readiness', day.readiness],
    ['load', day.load],
    ['sleep score', day.sleep.score],
    ['HRV', day.hrv],
    ['resting HR', day.restingHr],
  ];
  if (wide) {
    entries.push(['breathing rate', day.respiratoryRate], ['blood oxygen', day.spo2], ['skin temperature', day.skinTempC]);
  }
  const notes = entries
    .filter(([, derived]) => derived.value === null)
    .map(([name, derived]) => `${name}: ${derived.reason ?? 'no value'}`);
  if (day.sleep.asleepS === null) notes.push('sleep duration: no main night found');
  if (wide) {
    const stages = day.sleep.stages;
    if (stages === undefined) notes.push('sleep stages: not computed');
    else if (stages.totals === null) notes.push(`sleep stages: ${stages.reason ?? 'no value'}`);
    if (day.steps === null) notes.push('steps: no-data');
  }
  return notes;
}

export function summarizeDay(day: DayRecord): Record<string, unknown> {
  return {
    day: day.day,
    readiness: day.readiness,
    readinessCalibrating: day.readinessCalibrating,
    load: day.load,
    sleepScore: day.sleep.score,
    hrv: day.hrv,
    restingHr: day.restingHr,
    sleepAsleepS: day.sleep.asleepS,
    flags: day.flags,
  };
}

async function run(ctx: Context): Promise<CommandResult> {
  const last = ctx.args.int('last', 1, 3650) ?? DEFAULT_LAST;
  const store = await ctx.store();
  const device = chooseStored(await store.listDevices(), ctx.deviceSelector);
  const all = await store.listDays(device.id, '0000-01-01', '9999-12-31');
  const days = all.slice(-last);
  if (days.length === 0) {
    ctx.log('No day records yet. Run `recompute`, `sync` or `sim --days 3` first.');
    return { json: { deviceId: device.id, days: [] } };
  }
  const wide = ctx.args.flag('wide');
  const header = ['Date', 'Readiness', 'Load', 'Sleep score', 'HRV ms', 'Resting HR', 'Slept'];
  if (wide) header.push('Breaths/min', 'SpO2 %', 'Skin °C', ...SLEEP_STAGES.map((stage) => STAGE_HEADERS[stage]), 'Steps');
  const rows = days.map((day) => [
    day.day,
    `${cell(day.readiness)}${day.readinessCalibrating && day.readiness.value !== null ? '*' : ''}`,
    toDisplayLoadOrNull(day.load.value)?.toString() ?? '-',
    cell(day.sleep.score),
    cell(day.hrv),
    cell(day.restingHr),
    sleepDuration(day),
    ...(wide ? wideCells(day) : []),
  ]);
  const alignRight = header.slice(1).map((_, i) => i + 1);
  for (const line of table(header, rows, alignRight)) {
    ctx.log(line);
  }
  if (days.some((d) => d.readinessCalibrating && d.readiness.value !== null)) {
    ctx.log('* readiness is still calibrating (first nights)');
  }
  const gaps = days.flatMap((day) => {
    const notes = [...missing(day, wide), ...day.flags.map((flag) => `flag: ${flag}`)];
    return notes.length === 0 ? [] : [`${day.day}  ${notes.join('; ')}`];
  });
  if (gaps.length > 0) {
    ctx.log('\nMissing values and flags:');
    for (const gap of gaps) ctx.log(`  ${gap}`);
  }
  return { json: { deviceId: device.id, days } };
}

export const daysCommand: Command = {
  name: 'days',
  summary: 'Show readiness, load, sleep, HRV and resting HR. Add --wide for breathing rate, SpO2, skin temperature, sleep stages and steps',
  usage: ['days [--last n] [--wide]'],
  options: { last: { type: 'string' }, wide: { type: 'boolean' } },
  bluetooth: false,
  run,
};
